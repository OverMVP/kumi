import ts from "typescript";
import { analyze, createRule } from "../analysis.ts";

export default createRule({
    name: "ref-shape-test",
    meta: {
        type: "problem",
        docs: {
            description:
                "Identify a Kumi ref with isRef without reading its value or mistaking its Lua table for an array.",
        },
        schema: [],
        messages: { shape: "Use isRef(value) from @kumi/state to distinguish a Kumi ref from ordinary data." },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        return {
            BinaryExpression(node) {
                if (
                    node.operator === "in" &&
                    node.left.type === "Literal" &&
                    node.left.value === "value" &&
                    analysis.containsRef(analysis.type(node.right))
                )
                    context.report({ node, messageId: "shape" });
            },
            CallExpression(node) {
                if (
                    node.arguments.length !== 1 ||
                    node.callee.type !== "MemberExpression" ||
                    node.callee.computed ||
                    node.callee.property.type !== "Identifier" ||
                    node.callee.property.name !== "isArray"
                )
                    return;
                const declaration = analysis.symbol(node.callee.property)?.declarations?.[0];
                if (
                    declaration === undefined ||
                    !analysis.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
                )
                    return;
                const input = node.arguments[0];
                if (
                    input.type !== "SpreadElement" &&
                    analysis.containsRef(analysis.type(input)) &&
                    (analysis.type(input).flags & ts.TypeFlags.Any) === 0
                )
                    context.report({ node, messageId: "shape" });
            },
        };
    },
});
