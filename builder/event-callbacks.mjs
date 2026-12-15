// A subscription owns these synchronous callbacks. Hoist inside its lexical
// scope, never across component instances or out of a conditional registration.
export function eventCallbacks(ts, checker, file, sdkPath, isDevBuild) {
    const groups = new Map(), lifted = new Set();
    function sdkCall(call, name, path) {
        if (!ts.isIdentifier(call.expression)) return false;
        const ref = checker.getSymbolAtLocation(call.expression);
        const symbol = ref?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(ref) : ref;
        return symbol?.name === name && symbol.valueDeclaration && sdkPath(symbol.valueDeclaration) === path;
    }
    function stable(handler, arrow) {
        function depends(node) {
            if (ts.isTypeNode(node)) return false;
            if (node.kind === ts.SyntaxKind.ThisKeyword || ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)
                || ts.isJsxFragment(node)) return true;
            if (!ts.isIdentifier(node)) return ts.forEachChild(node, depends);
            if (node.text === "arguments" || node.text === "$vararg") return true;
            const symbol = ts.isShorthandPropertyAssignment(node.parent)
                ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
            const decl = symbol?.valueDeclaration;
            return decl && decl.getSourceFile() === file && decl.pos >= handler.pos && decl.end <= handler.end
                && !(decl.pos >= arrow.pos && decl.end <= arrow.end);
        }
        return !depends(arrow);
    }
    function collect(node, handler, group) {
        if (ts.isIfStatement(node) && isDevBuild(node.expression)) return;
        ts.forEachChild(node, child => { collect(child, handler, group); });
        if (!ts.isCallExpression(node) || node.arguments.length !== 1 || node.questionDotToken) return;
        const arrow = node.arguments[0];
        if (!ts.isArrowFunction(arrow) || arrow.modifiers?.length || group.length >= 6) return;
        const name = node.expression;
        const visit = ts.isPropertyAccessExpression(name) && name.name.text === "forEachActive"
            && checker.getResolvedSignature(node)?.getDeclaration();
        if (!(visit && sdkPath(visit) === "wow/nameplates-driver.ts")
            && !sdkCall(node, "batch", "state/setup-store-persistence.ts")
            && !sdkCall(node, "batchResult", "state/setup-store-persistence.ts")
            && !sdkCall(node, "protect", "wow/protect.ts")) return;
        if (!stable(handler, arrow)) return;
        group.push(arrow);
        lifted.add(node);
    }
    function visit(node) {
        if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
            && sdkCall(node.expression, "useEvent", "wow/hooks.ts")) {
            const handler = node.expression.arguments[1];
            if (handler && ts.isArrowFunction(handler)) {
                const group = [];
                collect(handler.body, handler, group);
                if (group.length) groups.set(node, group);
                return;
            }
        }
        ts.forEachChild(node, visit);
    }
    if (file.text.includes("useEvent")) visit(file);
    return { groups, lifted };
}
