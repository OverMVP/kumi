// A synchronous batch never publishes the callback. Its identity cannot be observed.
// Lift only stable inputs. In particular a mutable local can change *inside* the batch.
export function batchPlans(ts, checker, file, sdkPath) {
    const plans = [];
    function captures(arrow) {
        const inputs = new Map();
        function unsafe(node) {
            if (ts.isTypeNode(node)) return false;
            if (ts.isFunctionLike(node) || node.kind === ts.SyntaxKind.ThisKeyword || ts.isJsxElement(node)
                || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return true;
            if (!ts.isIdentifier(node)) return ts.forEachChild(node, unsafe);
            const parent = node.parent;
            if ((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) && parent.name === node) return false;
            if (node.text === "arguments" || node.text === "$vararg") return true;
            const symbol = ts.isShorthandPropertyAssignment(parent)
                ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(node);
            if (!symbol || symbol.flags & ts.SymbolFlags.Alias || node.text === "undefined") return false;
            const decl = symbol.valueDeclaration;
            if (!decl || decl.getSourceFile() !== file || decl.pos >= arrow.pos && decl.end <= arrow.end) return false;
            const stable = ts.isVariableDeclaration(decl) && (decl.parent.flags & ts.NodeFlags.Const)
                || ts.isFunctionDeclaration(decl) && decl.body;
            if (!stable || !decl.name || !ts.isIdentifier(decl.name) || decl.end > arrow.pos) return true;
            inputs.set(symbol, decl.name);
            return inputs.size > 3;
        }
        if (!unsafe(arrow.body)) return [...inputs.values()];
    }
    function visit(node) {
        if (plans.length >= 12) return;
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && !node.questionDotToken
            && node.arguments.length === 1 && ts.isArrowFunction(node.arguments[0]) && !node.arguments[0].parameters.length
            && !node.arguments[0].modifiers && ts.findAncestor(node, ts.isFunctionLike)) {
            const symbol = checker.getSymbolAtLocation(node.expression);
            const target = symbol?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : undefined;
            if (target?.name === "batch" && target.valueDeclaration && sdkPath(target.valueDeclaration) === "state/setup-store-persistence.ts") {
                const inputs = captures(node.arguments[0]);
                if (inputs) plans.push({ call: node, inputs });
            }
        }
        ts.forEachChild(node, visit);
    }
    if (file.text.includes("=>")) visit(file);
    return plans;
}
