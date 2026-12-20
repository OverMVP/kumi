import type { TSESTree } from "@typescript-eslint/utils";
import { analyze, createRule, memberName } from "../analysis.ts";

const frequentEvents = new Set([
    "BAG_UPDATE",
    "BAG_UPDATE_DELAYED",
    "BAG_UPDATE_COOLDOWN",
    "ITEM_DATA_LOAD_RESULT",
    "UNIT_HEALTH",
    "UNIT_POWER_UPDATE",
    "UNIT_POWER_FREQUENT",
    "UNIT_AURA",
    "UNIT_HEAL_PREDICTION",
    "UNIT_ABSORB_AMOUNT_CHANGED",
    "UNIT_HEAL_ABSORB_AMOUNT_CHANGED",
    "UNIT_THREAT_LIST_UPDATE",
    "UNIT_THREAT_SITUATION_UPDATE",
    "NAME_PLATE_UNIT_ADDED",
    "NAME_PLATE_UNIT_REMOVED",
]);
const objectCopies = new Set(["keys", "values", "entries", "fromEntries"]);
const arrayFactories = new Set(["from", "of"]);
const collections = new Set([
    "map",
    "filter",
    "slice",
    "concat",
    "flat",
    "flatMap",
    ...objectCopies,
    ...arrayFactories,
]);
const reactive = ["computed", "computedResult", "followRef", "watch", "watchEffect"];

type Cost = "work" | "spread" | "tuple";

function callback(node: TSESTree.Node) {
    return (
        node.type === "ArrowFunctionExpression" ||
        node.type === "FunctionExpression" ||
        node.type === "FunctionDeclaration"
    );
}

export default createRule({
    name: "hot-path-work",
    meta: {
        type: "problem",
        docs: { description: "Avoid repeated Lua table copies in reactive and frequent native callbacks." },
        schema: [],
        messages: {
            work: "This frequent callback creates a collection. Iterate the source directly or coalesce updates before building the result.",
            spread: "Spreading into a new table copies its contents on every run. Read the needed fields directly or prepare a stable value outside the callback.",
            tuple: "This watch callback ignores the new table. Track the inputs without creating a fresh identity on every run.",
        },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        const frequent = new Set<TSESTree.Node>();
        const effects = new Set<TSESTree.Node>();
        const tracked = new Set<TSESTree.Node>();
        const ignored = new Set<TSESTree.Node>();
        const candidates: { node: TSESTree.Node; owner: TSESTree.Node; kind: Cost; clone: boolean }[] = [];

        function resolve(node: TSESTree.Node | undefined) {
            if (node?.type === "Identifier") node = analysis.initializer(node);
            while (node?.type === "TSAsExpression" || node?.type === "TSSatisfiesExpression") node = node.expression;
            return node && callback(node) ? node : undefined;
        }
        function candidate(node: TSESTree.Node, kind: Cost, clone = false) {
            for (let parent = node.parent; parent; parent = parent.parent) {
                if (callback(parent)) {
                    candidates.push({ node, owner: parent, kind, clone });
                    return;
                }
            }
        }
        function register(node: TSESTree.CallExpression) {
            const callee = node.callee.type === "MemberExpression" ? node.callee.property : node.callee;
            if (callee.type !== "Identifier") return;
            const symbol = analysis.symbol(callee);
            if (!symbol) return;
            if (
                (symbol.name === "useEvent" || symbol.name === "tryUseEvent") &&
                analysis.isSdk(callee, "@kumi/wow", symbol.name)
            ) {
                const event = analysis.constant(node.arguments[0]);
                if (typeof event === "string" && frequentEvents.has(event)) {
                    const fn = resolve(node.arguments[1]);
                    if (fn) frequent.add(fn);
                }
            } else if (
                symbol.name === "createFrameTicker" &&
                analysis.isSdk(callee, "@kumi/wow", "createFrameTicker")
            ) {
                const fn = resolve(node.arguments[2]);
                if (fn) frequent.add(fn);
            } else if (reactive.includes(symbol.name) && analysis.isSdk(callee, "@kumi/state", symbol.name)) {
                const read = resolve(node.arguments[0]);
                if (read) {
                    tracked.add(read);
                    if (symbol.name === "watchEffect") effects.add(read);
                }
                if (symbol.name === "watch") {
                    const change = resolve(node.arguments[1]);
                    if (change) effects.add(change);
                    // A comparator may consume the payload even if the change callback ignores it.
                    const options = node.arguments[2];
                    const ignoresPayload =
                        !options ||
                        options.type === "Literal" ||
                        (options.type === "ObjectExpression" &&
                            options.properties.every(
                                (field) =>
                                    field.type === "Property" &&
                                    !field.computed &&
                                    field.key.type === "Identifier" &&
                                    (field.key.name === "immediate" ||
                                        (field.key.name === "equals" && analysis.constant(field.value) === false)),
                            ));
                    if (
                        ignoresPayload &&
                        read &&
                        change &&
                        change.params.every((p) => p.type === "Identifier" && p.name === "this")
                    )
                        ignored.add(read);
                }
            }
        }
        return {
            "ArrayExpression, ObjectExpression"(node: TSESTree.ArrayExpression | TSESTree.ObjectExpression) {
                const items = node.type === "ArrayExpression" ? node.elements : node.properties;
                let parent = node.parent;
                let child: TSESTree.Node = node;
                while (
                    parent.type === "TSAsExpression" ||
                    parent.type === "TSSatisfiesExpression" ||
                    parent.type === "TSNonNullExpression" ||
                    (parent.type === "ConditionalExpression" && parent.test !== child)
                ) {
                    child = parent;
                    parent = parent.parent;
                }
                const returned = parent.type === "ReturnStatement" || parent.type === "ArrowFunctionExpression";
                if (items.some((item) => item?.type === "SpreadElement"))
                    candidate(node, "spread", returned && items.length === 1);
                else if (returned) candidate(node, "tuple");
            },
            CallExpression(node) {
                if (node.arguments.length > 0) register(node);
                const method = memberName(node.callee);
                if (!method || !collections.has(method) || node.callee.type !== "MemberExpression") return;
                const target = node.callee.object;
                const library = (item: TSESTree.Node) =>
                    analysis
                        .symbol(item)
                        ?.declarations?.some((declaration) =>
                            analysis.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
                        );
                if (!library(node.callee.property)) return;
                if (objectCopies.has(method) || arrayFactories.has(method)) {
                    const owner = objectCopies.has(method) ? "Object" : "Array";
                    if (target.type !== "Identifier" || target.name !== owner || !library(target)) return;
                } else {
                    const receiver = analysis.type(target);
                    if (
                        !(receiver.isUnion() ? receiver.types : [receiver]).every(
                            (type) => analysis.checker.isArrayType(type) || analysis.checker.isTupleType(type),
                        )
                    )
                        return;
                }
                candidate(node, "work");
            },
            "Program:exit"() {
                // Registrations may follow the handler declaration. Never attribute a deferred nested callback to its parent.
                for (const { node, owner, kind, clone } of candidates) {
                    if (kind === "tuple") {
                        if (ignored.has(owner)) context.report({ node, messageId: kind });
                        continue;
                    }
                    const copied =
                        kind === "spread" &&
                        (effects.has(owner) || ignored.has(owner) || (clone && tracked.has(owner)));
                    if (!frequent.has(owner) && !copied) continue;
                    const scalar = context.settings.kumiScalarRecord;
                    if (
                        kind === "spread" &&
                        node.type === "ObjectExpression" &&
                        typeof scalar === "function" &&
                        scalar(analysis.checker, analysis.toTs(node))
                    )
                        continue;
                    context.report({ node, messageId: kind });
                }
            },
        };
    },
});
