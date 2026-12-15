// A chain evaluates its attributes from the outside in, then calls the components
// from the inside out. Siblings could interleave calls with later attributes.
export function componentTemplates(ts, checker, calls) {
    const groups = new Map();
    function chain(root) {
        const structure = [], args = [];
        let node = root;
        while (node) {
            const plan = calls.get(node);
            if (plan?.spec.helper !== "jsxComponent" || !ts.isIdentifier(node.tagName)) return;
            const symbol = checker.getSymbolAtLocation(node.tagName);
            if (!symbol || !(symbol.flags & ts.SymbolFlags.Alias)) return;
            const names = [];
            for (const attr of node.attributes.properties) {
                names.push(attr.name.text);
                args.push(attr);
            }
            if (args.length > 10 || structure.length >= 5) return;
            structure.push([node.tagName.text, names]);
            if (ts.isJsxSelfClosingElement(node)) break;
            const children = node.parent.children.filter(child => ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child));
            if (children.length !== 1) return;
            node = children[0].openingElement ?? children[0];
        }
        if (structure.length < 2) return;
        return { root, args, shape: JSON.stringify(structure) };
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
