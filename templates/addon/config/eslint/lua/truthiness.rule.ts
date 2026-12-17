import type { TSESTree } from "@typescript-eslint/utils";
import ts from "typescript";
import { analyze, createRule, memberName } from "../analysis.ts";

export default createRule({
    name: "truthiness",
    meta: {
        type: "problem",
        docs: { description: "Compare values explicitly when their documented empty state is truthy in Lua." },
        schema: [],
        messages: { empty: "Lua treats 0 and empty text as true. Compare this known empty-capable value explicitly." },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        function emptyCapable(node: TSESTree.Node): boolean {
            if (node.type === "MemberExpression") {
                const name = memberName(node);
                if (name === "value" && node.object.type === "Identifier") {
                    const initial = analysis.initializer(node.object);
                    if (initial?.type !== "CallExpression" || !analysis.isSdk(initial.callee, "@kumi/state", "ref"))
                        return false;
                    const first = initial.arguments[0];
                    if (!first) return false;
                    const value = analysis.constant(first);
                    const flags = analysis.type(node).flags;
                    return (
                        (value === "" && (flags & ts.TypeFlags.String) !== 0) ||
                        (value === 0 && (flags & ts.TypeFlags.Number) !== 0)
                    );
                }
                if (name !== "length" && name !== "size") return false;
                const declaration = analysis.symbol(node.property)?.declarations?.[0];
                if (
                    declaration === undefined ||
                    !analysis.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
                )
                    return false;
                const receiver = analysis.type(node.object);
                if (name === "length")
                    return (
                        (analysis.checker.isArrayType(receiver) && !analysis.checker.isTupleType(receiver)) ||
                        (receiver.flags & ts.TypeFlags.String) !== 0
                    );
                return ["Map", "ReadonlyMap", "Set", "ReadonlySet"].includes(receiver.getSymbol()?.name ?? "");
            }
            if (node.type === "LogicalExpression" && node.operator === "??") {
                const fallback = analysis.constant(node.right);
                return fallback === "" || fallback === 0;
            }
            const literal = analysis.constant(node);
            return literal === "" || literal === 0;
        }
        function check(node: TSESTree.Node) {
            if (node.type === "LogicalExpression" && node.operator !== "??") check(node.right);
            else if (emptyCapable(node)) context.report({ node, messageId: "empty" });
        }
        return {
            IfStatement: (node) => check(node.test),
            WhileStatement: (node) => check(node.test),
            DoWhileStatement: (node) => check(node.test),
            ForStatement: (node) => {
                if (node.test !== null) check(node.test);
            },
            ConditionalExpression: (node) => check(node.test),
            UnaryExpression: (node) => {
                if (node.operator === "!") check(node.argument);
            },
            LogicalExpression: (node) => {
                if (node.operator !== "??") check(node.left);
            },
        };
    },
});
