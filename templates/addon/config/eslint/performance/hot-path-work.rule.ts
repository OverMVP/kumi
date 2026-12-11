import { analyze, createRule, memberName } from "../analysis.ts";

const frequentEvents = new Set(["UNIT_HEALTH", "UNIT_POWER_UPDATE", "UNIT_AURA", "UNIT_THREAT_LIST_UPDATE"]);

export default createRule({
    name: "hot-path-work",
    meta: {
        type: "suggestion",
        docs: { description: "Identify concrete repeated collection work in frequent native event handlers." },
        schema: [],
        messages: {
            work: "This frequent event allocates a temporary collection. Coalesce by unit or slot before reading and preparing data.",
        },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        return {
            CallExpression(node) {
                if (!["map", "filter", "slice", "keys", "values", "entries"].includes(memberName(node.callee) ?? ""))
                    return;
                if (node.callee.type !== "MemberExpression") return;
                const receiver = analysis.type(node.callee.object);
                const array = receiver.isUnion()
                    ? receiver.types.every((type) => analysis.checker.isArrayType(type))
                    : analysis.checker.isArrayType(receiver);
                const objectHelpers =
                    node.callee.object.type === "Identifier" &&
                    node.callee.object.name === "Object" &&
                    analysis
                        .symbol(node.callee.object)
                        ?.declarations?.some((declaration) =>
                            analysis.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
                        );
                if (!array && !objectHelpers) return;
                let handler = node.parent;
                while (
                    handler !== undefined &&
                    handler.type !== "ArrowFunctionExpression" &&
                    handler.type !== "FunctionExpression"
                ) {
                    if (handler.type === "Program" || handler.type === "FunctionDeclaration") return;
                    handler = handler.parent;
                }
                const registration = handler?.parent;
                if (
                    registration?.type !== "CallExpression" ||
                    registration.arguments[1] !== handler ||
                    !analysis.isSdk(registration.callee, "@kumi/wow", "useEvent")
                )
                    return;
                const event = registration.arguments[0];
                if (event?.type !== "Literal" || typeof event.value !== "string" || !frequentEvents.has(event.value))
                    return;
                const symbol =
                    node.callee.type === "MemberExpression" ? analysis.symbol(node.callee.property) : undefined;
                if (
                    symbol?.declarations?.some((declaration) =>
                        analysis.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
                    )
                ) {
                    context.report({ node, messageId: "work" });
                }
            },
        };
    },
});
