import type { TSESTree } from "@typescript-eslint/utils";
import ts from "typescript";
import { analyze, createRule, memberName } from "../analysis.ts";

export default createRule({
    name: "stable-list",
    meta: {
        type: "suggestion",
        docs: { description: "Keep membership sources stable when deriving a keyed JSX list." },
        schema: [],
        messages: {
            list: "This keyed-list source rebuilds an array on each notification. Consider useStableList or a content equality option.",
        },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        const candidates = new Map<ts.Symbol, TSESTree.Node>();
        const consumed = new Set<ts.Symbol>();
        return {
            VariableDeclarator(node) {
                if (node.id.type !== "Identifier" || node.init?.type !== "CallExpression") return;
                const call = node.init;
                const producer =
                    ["computed", "followRef"].some((name) => analysis.isSdk(call.callee, "@kumi/state", name)) ||
                    analysis.isSdk(call.callee, "@kumi/core", "derived");
                if (!producer || call.arguments.length !== 1) return;
                const callback = call.arguments[0];
                if (callback.type !== "ArrowFunctionExpression" || callback.body.type === "BlockStatement") return;
                const result = callback.body;
                if (
                    result.type === "ArrayExpression" &&
                    result.elements.every((item) => item === null || item.type === "Literal")
                )
                    return;
                const element = analysis.checker.getIndexTypeOfType(analysis.type(result), ts.IndexKind.Number);
                const scalar = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike;
                if (
                    element === undefined ||
                    !(element.isUnion() ? element.types : [element]).every((type) => (type.flags & scalar) !== 0)
                )
                    return;
                const symbol = analysis.symbol(node.id);
                const libraryMethod =
                    result.type === "CallExpression" &&
                    result.callee.type === "MemberExpression" &&
                    analysis
                        .symbol(result.callee.property)
                        ?.declarations?.some((declaration) =>
                            analysis.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
                        );
                if (
                    symbol !== undefined &&
                    (result.type === "ArrayExpression" ||
                        (libraryMethod &&
                            result.type === "CallExpression" &&
                            ["map", "filter", "slice"].includes(memberName(result.callee) ?? "")))
                ) {
                    candidates.set(symbol, result);
                }
            },
            CallExpression(node) {
                if (memberName(node.callee) !== "map" || node.callee.type !== "MemberExpression") return;
                const source = node.callee.object;
                if (
                    source.type !== "MemberExpression" ||
                    memberName(source) !== "value" ||
                    source.object.type !== "Identifier"
                )
                    return;
                const callback = node.arguments[0];
                if (
                    callback?.type === "ArrowFunctionExpression" &&
                    ["JSXElement", "JSXFragment"].includes(callback.body.type)
                ) {
                    const symbol = analysis.symbol(source.object);
                    if (symbol !== undefined) consumed.add(symbol);
                }
            },
            "Program:exit"() {
                for (const [name, node] of candidates)
                    if (consumed.has(name)) context.report({ node, messageId: "list" });
            },
        };
    },
});
