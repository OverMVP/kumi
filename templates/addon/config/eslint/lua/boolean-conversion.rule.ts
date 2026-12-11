import { analyze, createRule } from "../analysis.ts";
import ts from "typescript";

export default createRule({
    name: "boolean-conversion",
    meta: {
        type: "problem",
        docs: { description: "Use an explicit domain comparison for the unsupported JavaScript Boolean conversion." },
        schema: [],
        messages: {
            conversion:
                "Use an explicit comparison for this value. The global Boolean conversion is unavailable in Lua.",
        },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        return {
            Identifier(node) {
                if (node.name !== "Boolean") return;
                let ancestor = analysis.toTs(node).parent;
                while (ancestor !== undefined) {
                    if (ts.isTypeNode(ancestor)) return;
                    if (ts.isExpressionStatement(ancestor) || ts.isStatement(ancestor)) break;
                    ancestor = ancestor.parent;
                }
                const declaration = analysis.symbol(node)?.valueDeclaration;
                if (
                    declaration !== undefined &&
                    analysis.program.isSourceFileDefaultLibrary(declaration.getSourceFile()) &&
                    node.parent.type !== "TSTypeReference" &&
                    node.parent.type !== "TSQualifiedName" &&
                    (node.parent.type !== "MemberExpression" || node.parent.property === node)
                )
                    context.report({ node, messageId: "conversion" });
            },
        };
    },
});
