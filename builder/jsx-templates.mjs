// The template arguments are evaluated before the first component call.
// After a sibling call only reads whose value cannot change may move forward.
export function componentTemplates(ts, checker, calls) {
    const groups = new Map();
    function stable(attr) {
        const init = attr.initializer;
        if (!init || ts.isStringLiteral(init)) return true;
        const expr = init.expression;
        if (!expr) return false;
        if (ts.isIdentifier(expr)) {
            const decl = checker.getSymbolAtLocation(expr)?.valueDeclaration;
            return decl && ts.isVariableDeclaration(decl) && (decl.parent.flags & ts.NodeFlags.Const) !== 0;
        }
        return ts.isStringLiteralLike(expr) || ts.isNumericLiteral(expr) ||
            expr.kind === ts.SyntaxKind.TrueKeyword || expr.kind === ts.SyntaxKind.FalseKeyword;
    }
    function chain(root) {
        const structure = [], args = [];
        let called = false;
        function visit(node) {
            const plan = calls.get(node);
            if (!plan || plan.dynamic || plan.spread || plan.style || !ts.isIdentifier(node.tagName)) return false;
            if (!plan.kind) {
                const symbol = checker.getSymbolAtLocation(node.tagName);
                if (plan.spec.helper !== "jsxComponent" || !symbol || !(symbol.flags & ts.SymbolFlags.Alias)) return false;
            }
            const names = [];
            for (const attr of node.attributes.properties) {
                if (called && !stable(attr)) return false;
                names.push(attr.name.text);
                args.push(attr);
            }
            if (args.length > 10 || structure.length >= 5) return false;
            const children = ts.isJsxSelfClosingElement(node) ? [] :
                node.parent.children.filter(child => ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child));
            structure.push([node.tagName.text, names, children.length, plan.literal, plan.checks]);
            for (const child of children) if (!visit(child.openingElement ?? child)) return false;
            called = true;
            return true;
        }
        if (!visit(root) || structure.length < 2) return;
        return { root, args, shape: JSON.stringify(structure), siblings: structure.some(node => node[2] > 1) };
    }
    for (const node of calls.keys()) {
        if (!ts.isJsxOpeningElement(node)) continue;
        const site = chain(node);
        if (!site) continue;
        if (!groups.has(site.shape)) groups.set(site.shape, []);
        groups.get(site.shape).push(site);
    }
    const selected = [], covered = new Set();
    for (const sites of groups.values()) {
        const independent = sites.filter(site => !covered.has(site.root));
        if (independent.length < 3) continue;
        selected.push(independent);
        for (const { root } of independent) {
            function cover(child) {
                if (ts.isJsxOpeningElement(child)) covered.add(child);
                if (!ts.isJsxAttribute(child)) ts.forEachChild(child, cover);
            }
            cover(root.parent);
        }
        if (selected.length >= 8) break;
    }
    return selected;
}
