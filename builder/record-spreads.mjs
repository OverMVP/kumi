// The declaration and every consumer form one plan. Never re-evaluate an
// initializer or elide an object whose identity or mutations can be observed.
const cache = new WeakMap();

export function recordSpreads(ts, checker, file) {
    const cached = cache.get(file);
    if (cached && cached.checker === checker) return cached;
    const plan = { checker, elided: new WeakSet(), expanded: new WeakMap() };
    cache.set(file, plan);
    if (!checker || !file.text.includes("...")) return plan;

    const candidates = new Map();
    function collect(node) {
        if (ts.isSpreadAssignment(node) && ts.isIdentifier(node.expression)) {
            const name = node.expression.text;
            if (!candidates.has(name)) candidates.set(name, []);
        }
        ts.forEachChild(node, collect);
    }
    collect(file);
    if (!candidates.size) return plan;

    // Include shorthand, exports and JSX. Even a shadowed name conservatively
    // disqualifies a candidate. The checker also confirms the actual binding.
    function index(node) {
        if (ts.isIdentifier(node)) candidates.get(node.text)?.push(node);
        ts.forEachChild(node, index);
    }
    index(file);

    function stable(field) {
        if (!ts.isPropertyAssignment(field)) return false;
        const value = field.initializer;
        if (ts.isStringLiteral(value) || ts.isNumericLiteral(value)
            || value.kind === ts.SyntaxKind.TrueKeyword || value.kind === ts.SyntaxKind.FalseKeyword) return true;
        if (!ts.isIdentifier(value)) return false;
        const decl = checker.getSymbolAtLocation(value)?.valueDeclaration;
        return decl && ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name)
            && ts.isVariableDeclarationList(decl.parent) && (decl.parent.flags & ts.NodeFlags.Const)
            && decl.initializer && decl.getSourceFile() === file && decl.end < value.pos;
    }

    function fieldsAt(use, decl, statement, source) {
        if (!ts.isSpreadAssignment(use.parent) || checker.getSymbolAtLocation(use)?.valueDeclaration !== decl) return;
        const target = use.parent.parent;
        if (!ts.isObjectLiteralExpression(target)) return;
        // Only ordinary object expressions dominated by the declaration.
        let owner = target;
        while (owner.parent !== statement.parent) {
            if (!owner.parent || ts.isClassLike(owner)) return;
            if (ts.isFunctionLike(owner)) break;
            owner = owner.parent;
        }
        const captured = ts.isFunctionLike(owner);
        if (!captured && (owner.pos < statement.end || (!ts.isVariableStatement(owner) && !ts.isReturnStatement(owner)))) return;
        const names = new Set(), fields = [];
        for (const item of target.properties) {
            for (const field of item === use.parent ? source.properties : [item]) {
                if ((!ts.isPropertyAssignment(field) && !ts.isShorthandPropertyAssignment(field))
                    || (!ts.isIdentifier(field.name) && !ts.isStringLiteral(field.name))
                    || field.name.text === "__proto__" || names.has(field.name.text)) return;
                names.add(field.name.text);
                fields.push(field);
            }
        }
        return { target, fields, captured, use };
    }

    for (const [first, ...uses] of candidates.values()) {
        const decl = first.parent;
        if (!uses.length || !ts.isVariableDeclaration(decl) || decl.name !== first || !decl.initializer
            || !ts.isVariableDeclarationList(decl.parent) || !(decl.parent.flags & ts.NodeFlags.Const)
            || decl.parent.declarations.length !== 1) continue;
        const statement = decl.parent.parent;
        if (!ts.isVariableStatement(statement) || statement.modifiers?.length
            || !(ts.isBlock(statement.parent) || ts.isSourceFile(statement.parent) && ts.isExternalModule(file))) continue;
        let source = decl.initializer;
        while (ts.isAsExpression(source) || ts.isParenthesizedExpression(source) || ts.isSatisfiesExpression(source))
            source = source.expression;
        if (!ts.isObjectLiteralExpression(source) || !source.properties.length || !source.properties.every(stable)) continue;
        const sites = uses.map(use => fieldsAt(use, decl, statement, source));
        if (sites.some(site => !site)) continue;
        // A callback can run before the declaration or capture it across
        // invocations. Retain the binding and read its known fields in place.
        const retain = sites.some(site => site.captured);
        if (!retain) {
            plan.elided.add(statement);
            plan.elided.add(source);
        }
        for (const { target, fields, use } of sites) {
            plan.expanded.set(target, retain ? fields.map(field => field.parent === source
                ? { spreadSource: use, key: field.name.text } : field) : fields);
        }
    }
    return plan;
}
