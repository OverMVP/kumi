// A Result can travel as two Lua values only if every use of its producer and
// every consumer is visible here. Unknown cases keep the ordinary object ABI.
export function resultPairs(ts, checker, file, sdkPath) {
    const plan = { returns: new WeakMap(), declarations: new WeakMap(), reads: new WeakMap(), failures: new WeakMap() };
    if (!ts.isExternalModule(file)) return plan;

    function canonical(node, name) {
        let symbol = checker.getSymbolAtLocation(node);
        if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
        return symbol?.name === name && symbol.declarations?.some(decl => sdkPath(decl) === "src/result.ts");
    }

    function isFailure(node) {
        const type = checker.getTypeAtLocation(node);
        return type.symbol?.name === "Failure" && type.symbol.declarations?.some(d => sdkPath(d) === "src/result.ts");
    }

    const producers = new Map(), names = new Set();
    for (const fn of file.statements) {
        if (!ts.isFunctionDeclaration(fn) || !fn.name || !fn.body || fn.modifiers?.length || fn.asteriskToken
            || !fn.type || !ts.isTypeReferenceNode(fn.type) || !canonical(fn.type.typeName, "Result")
            || !ts.isReturnStatement(fn.body.statements.at(-1) ?? fn)) continue;
        const symbol = checker.getSymbolAtLocation(fn.name);
        if (!symbol || symbol.declarations?.length !== 1) continue;
        const returns = [];
        let valid = true, useful = false;
        function inspect(node) {
            if (!valid || ts.isFunctionLike(node)) return;
            if (ts.isTryStatement(node)) valid = false;
            else if (ts.isReturnStatement(node)) {
                const expr = node.expression;
                if (!expr) { valid = false; return; }
                if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)
                    && !expr.questionDotToken && canonical(expr.expression, "ok")
                    && expr.arguments.length === 1 && !ts.isSpreadElement(expr.arguments[0])) {
                    const value = expr.arguments[0];
                    const type = checker.getTypeAtLocation(value);
                    if (!(type.flags & (ts.TypeFlags.BooleanLike | ts.TypeFlags.Void | ts.TypeFlags.Undefined))) useful = true;
                    returns.push([expr, value]);
                } else {
                    if (!isFailure(expr)) valid = false;
                    else returns.push([expr, null]);
                }
            } else ts.forEachChild(node, inspect);
        }
        inspect(fn.body);
        if (!valid || !useful) continue;
        names.add(fn.name.text);
        producers.set(symbol, { fn, returns, consumers: [], valid: true });
    }
    if (!producers.size) return plan;

    // Include re-exports, shorthand properties and callbacks, not just direct calls.
    const uses = new Map();
    function index(node) {
        if (ts.isTypeNode(node)) return;
        if (ts.isIdentifier(node) && (names.has(node.text) || ts.isExportSpecifier(node.parent))) {
            const symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent)
                : ts.isExportSpecifier(node.parent) ? checker.getExportSpecifierLocalTargetSymbol(node.parent)
                : checker.getSymbolAtLocation(node);
            const producer = producers.get(symbol);
            if (producer && node !== producer.fn.name) {
                const call = node.parent, decl = call.parent;
                if (!ts.isCallExpression(call) || call.expression !== node || call.questionDotToken
                    || !ts.isVariableDeclaration(decl) || decl.initializer !== call || !ts.isIdentifier(decl.name)
                    || decl.type || !(decl.parent.flags & ts.NodeFlags.Const) || decl.parent.declarations.length !== 1
                    || !ts.isVariableStatement(decl.parent.parent) || !ts.isBlock(decl.parent.parent.parent)
                    || decl.parent.parent.parent.statements.some(ts.isFunctionDeclaration)) {
                    producer.valid = false;
                } else {
                    const consumer = { decl, reads: [], failures: [] };
                    producer.consumers.push(consumer);
                    uses.set(checker.getSymbolAtLocation(decl.name), consumer);
                }
            }
        }
        ts.forEachChild(node, index);
    }
    index(file);
    if (!uses.size) return plan;
    const locals = new Set([...uses.values()].map(c => c.decl.name.text));
    function fieldRead(access, node) {
        if (!ts.isPropertyAccessExpression(access) || access.expression !== node || access.questionDotToken
            || !["ok", "value", "reason", "trace"].includes(access.name.text)) return false;
        // A callee can observe its receiver even through a non-null assertion.
        let ref = access;
        while (ts.isParenthesizedExpression(ref.parent) || ts.isAsExpression(ref.parent)
            || ts.isNonNullExpression(ref.parent) || ts.isSatisfiesExpression(ref.parent)
            || ts.isTypeAssertionExpression(ref.parent)) ref = ref.parent;
        const parent = ref.parent;
        return !ts.isWriteAccess(access) && !ts.isWriteAccess(ref) && !ts.isDeleteExpression(parent)
            && !ts.isTaggedTemplateExpression(parent)
            && !((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === ref);
    }
    function check(node) {
        if (ts.isTypeNode(node)) return;
        if (ts.isIdentifier(node) && locals.has(node.text)) {
            const access = node.parent;
            const symbol = ts.isShorthandPropertyAssignment(access) ? checker.getShorthandAssignmentValueSymbol(access)
                : checker.getSymbolAtLocation(node);
            const consumer = uses.get(symbol);
            if (consumer && node !== consumer.decl.name) {
                const block = consumer.decl.parent.parent.parent;
                let owner = access;
                while (owner && owner !== block && !ts.isFunctionLike(owner) && !ts.isClassLike(owner)) owner = owner.parent;
                if (owner !== block || node.pos < consumer.decl.end) consumer.invalid = true;
                // The second return is the original Failure, so forwarding it preserves identity and trace.
                else if (ts.isReturnStatement(access) && isFailure(node)) consumer.failures.push(node);
                else if (!fieldRead(access, node)) consumer.invalid = true;
                else consumer.reads.push(access);
            }
        }
        ts.forEachChild(node, check);
    }
    check(file);
    for (const { valid, consumers, returns } of producers.values()) {
        if (!valid || !consumers.length || consumers.some(c => c.invalid || !c.reads.length)) continue;
        for (const [expr, value] of returns) plan.returns.set(expr, value);
        for (const consumer of consumers) {
            plan.declarations.set(consumer.decl, consumer);
            for (const failure of consumer.failures) plan.failures.set(failure, consumer);
            for (const read of consumer.reads) plan.reads.set(read, consumer);
        }
    }
    return plan;
}
