import { analyze, createRule } from "../analysis.ts";

export default createRule({
    name: "unused-source",
    meta: {
        type: "problem",
        docs: { description: "Avoid subscribing to clock or screen updates when nothing consumes the result." },
        schema: [],
        messages: { unused: "This subscribed source has no reader. Remove it or consume its returned state." },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        return {
            CallExpression(node) {
                if (!["useNow", "useScreenSize"].some((name) => analysis.isSdk(node.callee, "@kumi/wow", name))) return;
                const parent = node.parent;
                const discarded =
                    parent.type === "ExpressionStatement" ||
                    (parent.type === "UnaryExpression" && parent.operator === "void");
                if (discarded) context.report({ node, messageId: "unused" });
                else if (parent.type === "VariableDeclarator") {
                    const variables = context.sourceCode.getDeclaredVariables(parent);
                    if (
                        variables.length > 0 &&
                        variables.every((variable) => !variable.references.some((reference) => reference.isRead()))
                    ) {
                        context.report({ node, messageId: "unused" });
                    }
                }
            },
        };
    },
});
