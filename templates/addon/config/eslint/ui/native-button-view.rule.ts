import ts from "typescript";
import { analyze, createRule } from "../analysis.ts";

export default createRule({
    name: "native-button-view",
    meta: {
        type: "problem",
        docs: { description: "A native button's supplied visual must render a button root." },
        schema: [],
        messages: { root: "This native button view returns a non-button root. Render your shared Button as its root." },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);

        function unwrap(node: ts.Expression): ts.Expression {
            while (
                ts.isParenthesizedExpression(node) ||
                ts.isAsExpression(node) ||
                ts.isSatisfiesExpression(node) ||
                ts.isNonNullExpression(node)
            ) {
                node = node.expression;
            }
            return node;
        }

        function rootKind(node: ts.Expression): string | undefined {
            node = unwrap(node);
            if (ts.isConditionalExpression(node)) {
                const condition = analysis.checker.typeToString(analysis.checker.getTypeAtLocation(node.condition));
                if (condition === "true") return rootKind(node.whenTrue);
                if (condition === "false") return rootKind(node.whenFalse);
                const left = rootKind(node.whenTrue);
                const right = rootKind(node.whenFalse);
                if (left !== undefined && left !== "button") return left;
                if (right !== undefined && right !== "button") return right;
                return left === "button" && right === "button" ? "button" : undefined;
            }
            if (ts.isJsxFragment(node)) return "fragment";
            if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return;
            const tag = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName;
            return ts.isIdentifier(tag) && /^[a-z]/.test(tag.text) ? tag.text : undefined;
        }

        function viewFunction(node: ts.Node) {
            if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node))
                return node;
            const symbol = analysis.original(analysis.checker.getSymbolAtLocation(node));
            const declaration = symbol?.valueDeclaration;
            if (declaration !== undefined && ts.isFunctionDeclaration(declaration)) return declaration;
            if (
                declaration !== undefined &&
                ts.isVariableDeclaration(declaration) &&
                declaration.initializer !== undefined
            ) {
                const initializer = unwrap(declaration.initializer);
                if (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) return initializer;
            }
        }

        return {
            JSXOpeningElement(node) {
                const contract = analysis.exported("@kumi/wow", "NativeButtonProps");
                const expected =
                    contract === undefined
                        ? undefined
                        : analysis.checker.getDeclaredTypeOfSymbol(contract).getProperty("view");
                const signatures = analysis.checker.getSignaturesOfType(
                    analysis.type(node.name),
                    ts.SignatureKind.Call,
                );
                if (
                    expected === undefined ||
                    !signatures.some((signature) => {
                        const parameter = signature.parameters[0];
                        if (parameter === undefined) return false;
                        const props = analysis.checker.getTypeOfSymbolAtLocation(parameter, analysis.toTs(node));
                        return props.getProperty("view") === expected;
                    })
                )
                    return;
                const attribute = node.attributes.find(
                    (item) =>
                        item.type === "JSXAttribute" && item.name.type === "JSXIdentifier" && item.name.name === "view",
                );
                if (
                    attribute?.type !== "JSXAttribute" ||
                    attribute.value?.type !== "JSXExpressionContainer" ||
                    attribute.value.expression.type === "JSXEmptyExpression"
                )
                    return;
                const view = viewFunction(analysis.toTs(attribute.value.expression));
                if (view?.body === undefined) return;
                const kinds: (string | undefined)[] = [];
                if (!ts.isBlock(view.body)) kinds.push(rootKind(view.body));
                else {
                    function returns(node: ts.Node) {
                        if (ts.isReturnStatement(node)) {
                            kinds.push(node.expression === undefined ? undefined : rootKind(node.expression));
                        } else if (!ts.isFunctionLike(node)) ts.forEachChild(node, returns);
                    }
                    ts.forEachChild(view.body, returns);
                }
                if (kinds.some((kind) => kind !== undefined && kind !== "button")) {
                    context.report({ node: attribute.value, messageId: "root" });
                }
            },
        };
    },
});
