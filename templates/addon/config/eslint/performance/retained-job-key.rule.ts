import { analyze, createRule, memberName, normalizePath } from "../analysis.ts";

export default createRule({
    name: "retained-job-key",
    meta: {
        type: "problem",
        docs: { description: "Keep the identity of retained frame jobs available for reuse and cancellation." },
        schema: [],
        messages: {
            key: "Store this retained job key outside the repeated call. Reuse it and cancel it when its owner is disposed.",
        },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        return {
            CallExpression(node) {
                if (
                    memberName(node.callee) !== "queue" ||
                    node.callee.type !== "MemberExpression" ||
                    node.arguments.length < 3
                )
                    return;
                const declaration = analysis.symbol(node.callee.property)?.declarations?.[0];
                if (
                    declaration === undefined ||
                    !normalizePath(declaration.getSourceFile().fileName).endsWith("/src/frame-scheduler.ts")
                )
                    return;
                const [key, , options] = node.arguments;
                if (analysis.constantField(options, "retain") !== true) return;
                if (key.type === "ObjectExpression" || key.type === "ArrayExpression" || key.type === "NewExpression") {
                    context.report({ node: key, messageId: "key" });
                }
            },
        };
    },
});
