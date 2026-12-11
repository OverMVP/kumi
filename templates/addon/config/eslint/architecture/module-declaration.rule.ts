import { analyze, createRule, projectPath } from "../analysis.ts";

export default createRule({
    name: "module-declaration",
    meta: {
        type: "problem",
        docs: { description: "Put SDK module declarations in a dedicated app or feature manifest." },
        schema: [],
        messages: { location: "Declare this module in its own *.module.ts under src/modules/ or src/app/." },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        const path = projectPath(context);
        return {
            Decorator(node) {
                const expression = node.expression;
                if (expression.type !== "CallExpression" || !analysis.isSdk(expression.callee, "@kumi/core", "Module"))
                    return;
                if (!/^src\/(app|modules)\/.+\.module\.tsx?$/.test(path)) {
                    context.report({ node, messageId: "location" });
                }
            },
        };
    },
});
