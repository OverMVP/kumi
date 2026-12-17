// Expand declarations before the shorthand and token passes. Keep references relative to the declaring file.
export function composeClasses(root, load) {
    const targets = new Map();
    root.walkDecls("composes", declaration => {
        const rule = declaration.parent;
        if (rule.parent !== root || !/^\.[a-z][a-zA-Z0-9]*$/.test(rule.selector) || declaration.important) {
            throw declaration.error("composes requires one plain local class");
        }
        if (!targets.has(rule.selector)) targets.set(rule.selector, rule);
    });
    if (targets.size === 0) return root;
    const pending = new Set();
    function collect(module, selector, name, at, onlyBases = false) {
        const id = (module.source?.input.from ?? "") + selector;
        if (pending.has(id)) throw at.error("Circular composes reference to " + selector);
        pending.add(id);
        const bases = [], own = [];
        let found = false;
        function visit(rule, parent) {
            if (rule.type !== "rule") return;
            for (const original of rule.selectors) {
                if (original !== selector && !original.startsWith(selector + ":")) continue;
                if (original === selector && !parent) found = true;
                const copy = rule.clone({ selector: name + original.slice(selector.length) });
                copy.walkDecls("composes", declaration => {
                    const parsed = /^([a-z]\w*(?:\s+[a-z]\w*)*)(?:\s+from\s+["']([^"']+)["'])?$/.exec(declaration.value);
                    if (!parsed) throw declaration.error("Expected class names and optional relative CSS module path");
                    let source = module;
                    if (parsed[2]) {
                        if (!load || !/^\.\.?\//.test(parsed[2])) throw declaration.error("Expected a relative CSS module");
                        source = load(module, parsed[2]);
                    }
                    for (const base of parsed[1].split(/\s+/)) bases.push(...collect(source, "." + base, name, declaration));
                    declaration.remove();
                });
                own.push(parent ? parent.clone({ nodes: [copy] }) : copy);
            }
        }
        for (const node of module.nodes) {
            if (node.type === "atrule") for (const rule of node.nodes ?? []) visit(rule, node);
            else visit(node);
        }
        if (!found) throw at.error("Unknown composed class " + selector);
        pending.delete(id);
        return onlyBases ? bases : [...bases, ...own];
    }
    const expanded = root.clone({ nodes: [] });
    for (const [selector, rule] of targets) {
        for (const node of collect(root, selector, selector, rule, true)) expanded.append(node);
    }
    for (const node of root.nodes) {
        const copy = node.clone();
        if (copy.type === "rule") copy.walkDecls("composes", declaration => declaration.remove());
        expanded.append(copy);
    }
    return expanded;
}
