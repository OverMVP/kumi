export function readableHost(state, context, analysis, lowering) {
    const {
        emit, text,
    } = state;
    const {
        ts, K, checker, T, readableOverrides,
    } = context;
    const {
        hostGlobal, valueSymbol, sdkVariable, canonicalReveal, nativeMultiFunction, nativeMultiCall,
    } = analysis;
    const {
        callArguments, call,
    } = lowering;

    function readableMetatable(init, fieldCount) {
        if (!init || !ts.isCallExpression(init) || init.arguments.length !== 2
            || !ts.isIdentifier(init.expression) || init.expression.text !== "setmetatable"
            || !hostGlobal(valueSymbol(init.expression))) return;
        const [table, meta] = init.arguments;
        if (!ts.isObjectLiteralExpression(table) || !ts.isObjectLiteralExpression(meta)
            || meta.properties.length !== fieldCount
            || !meta.properties.every(field => ts.isPropertyAssignment(field) && ts.isIdentifier(field.name))) return;
        const fields = new Map(meta.properties.map(field => [field.name.text, field.initializer]));
        return { table, fields };
    }

    function readOnlyApiMetatable(initializer) {
        const view = readableMetatable(initializer, 3);
        if (!view || view.table.properties.length !== 0) return;
        const index = view.fields.get("__index");
        const write = view.fields.get("__newindex");
        if (!index || !ts.isIdentifier(index) || !write || !ts.isIdentifier(write)
            || view.fields.get("__metatable")?.kind !== K.FalseKeyword) return;
        return { index, reject: valueSymbol(write)?.valueDeclaration };
    }

    function readReadableNamespace(initializer, name, host, reject) {
        if (!ts.isIdentifier(initializer)) return;
        const symbol = valueSymbol(initializer);
        const declaration = sdkVariable(symbol, symbol?.name, "wow/readable-api.ts");
        const view = readOnlyApiMetatable(declaration?.initializer);
        if (!view || view.reject !== reject) return;
        const lookup = valueSymbol(view.index)?.valueDeclaration;
        if (!lookup || !ts.isFunctionDeclaration(lookup) || lookup.getSourceFile() !== declaration.getSourceFile()
            || !lookup.body || lookup.parameters.length !== 3) return;
        const [receiver, , key] = lookup.parameters;
        if (!ts.isIdentifier(receiver.name) || receiver.name.text !== "this"
            || !(checker.getTypeAtLocation(receiver).flags & T.Void) || !ts.isIdentifier(key.name)) return;

        const keySymbol = valueSymbol(key.name);
        const statements = lookup.body.statements;
        const exit = statements.at(-1);
        if (!exit || !ts.isReturnStatement(exit) || !exit.expression || !ts.isElementAccessExpression(exit.expression)) return;
        const nativeLookup = exit.expression;
        const target = nativeLookup.expression;
        if (!ts.isPropertyAccessExpression(target) || target.name.text !== name || !ts.isIdentifier(target.expression)
            || valueSymbol(target.expression) !== host || !ts.isIdentifier(nativeLookup.argumentExpression)
            || valueSymbol(nativeLookup.argumentExpression) !== keySymbol) return;

        const keys = new Set();
        for (const statement of statements.slice(0, -1)) {
            if (!ts.isIfStatement(statement) || statement.elseStatement || !ts.isReturnStatement(statement.thenStatement)
                || !statement.thenStatement.expression || !ts.isBinaryExpression(statement.expression)) return;
            const { left, operatorToken, right } = statement.expression;
            if (operatorToken.kind !== K.EqualsEqualsEqualsToken || !ts.isIdentifier(left)
                || valueSymbol(left) !== keySymbol || !ts.isStringLiteralLike(right)) return;
            keys.add(right.text);
        }
        return keys;
    }

    function readReadableOverrides(symbol) {
        const declaration = sdkVariable(symbol, "readableApi", "wow/readable-api.ts");
        const view = readOnlyApiMetatable(declaration?.initializer);
        if (!view) return;
        const { index, reject } = view;
        if (!reject || !ts.isFunctionDeclaration(reject) || reject.getSourceFile() !== declaration.getSourceFile()
            || reject.body?.statements.length !== 1) return;
        const [exit] = reject.body.statements;
        if (!ts.isReturnStatement(exit) || !exit.expression || !ts.isCallExpression(exit.expression)
            || !ts.isIdentifier(exit.expression.expression) || exit.expression.expression.text !== "error"
            || !hostGlobal(valueSymbol(exit.expression.expression))) return;
        const methods = sdkVariable(valueSymbol(index), "readableMethods", "wow/readable-api.ts");
        const lookup = readableMetatable(methods?.initializer, 1);
        const raw = lookup?.fields.get("__index");
        if (!raw || !ts.isIdentifier(raw)) return;
        const hostSymbol = valueSymbol(raw);
        const host = sdkVariable(hostSymbol, "api", "wow/native.ts")?.initializer;
        if (!host || !ts.isIdentifier(host) || host.text !== "_G" || !hostGlobal(valueSymbol(host))) return;
        const keys = new Set();
        const guardedReads = new Map();
        const guardedTuples = new Map();
        const namespaces = new Map();
        for (const field of lookup.table.properties) {
            if ((!ts.isMethodDeclaration(field) && !ts.isPropertyAssignment(field)) || !ts.isIdentifier(field.name)) return;
            const name = field.name.text;
            keys.add(name);
            if (ts.isMethodDeclaration(field)) {
                const forwarding = readableHostForwarding(field, hostSymbol, name);
                if (forwarding) guardedReads.set(name, forwarding);
                else {
                    const tuple = readableHostTupleForwarding(field, hostSymbol, name);
                    if (tuple) guardedTuples.set(name, tuple);
                }
            }
            if (ts.isPropertyAssignment(field)) {
                const nested = readReadableNamespace(field.initializer, name, hostSymbol, reject);
                if (nested) namespaces.set(name, nested);
            }
        }
        return { keys, guardedReads, guardedTuples, namespaces };
    }

    function readableHostForwarding(field, host, name) {
        if (field.parameters.length !== 2 || field.body?.statements.length !== 1) return false;
        const [receiver, rest] = field.parameters;
        if (!ts.isIdentifier(receiver.name) || receiver.name.text !== "this"
            || !(checker.getTypeAtLocation(receiver).flags & T.Void)
            || !rest.dotDotDotToken || !ts.isIdentifier(rest.name)) return false;
        const [exit] = field.body.statements;
        if (!ts.isReturnStatement(exit) || !exit.expression || !ts.isCallExpression(exit.expression)
            || exit.expression.arguments.length !== 1 || !ts.isIdentifier(exit.expression.expression)) return false;
        if (!canonicalRevealCall(exit.expression)) return false;

        const [raw] = exit.expression.arguments;
        if (!ts.isCallExpression(raw) || !ts.isPropertyAccessExpression(raw.expression)
            || raw.expression.name.text !== name || !ts.isIdentifier(raw.expression.expression)
            || valueSymbol(raw.expression.expression) !== host || raw.arguments.length !== 1) return false;
        const [arg] = raw.arguments;
        if (!ts.isSpreadElement(arg) || !ts.isIdentifier(arg.expression)
            || valueSymbol(arg.expression)?.valueDeclaration !== rest || raw.expression.questionDotToken) return false;
        return raw.questionDotToken ? "optional" : "required";
    }

    function canonicalRevealCall(node) {
        if (!ts.isCallExpression(node) || node.flags & ts.NodeFlags.OptionalChain || node.arguments.length !== 1
            || !ts.isIdentifier(node.expression)) return false;
        const reveal = valueSymbol(node.expression)?.valueDeclaration;
        const guard = reveal && checker.resolveName("isSecret", reveal, ts.SymbolFlags.Value, false)?.valueDeclaration;
        return canonicalReveal(reveal, guard);
    }

    function readableHostTupleForwarding(field, host, name) {
        if (field.parameters.length < 1 || field.parameters.length > 2 || field.body?.statements.length !== 2) return;
        const [receiver, input] = field.parameters;
        if (!ts.isIdentifier(receiver.name) || receiver.name.text !== "this"
            || !(checker.getTypeAtLocation(receiver).flags & T.Void)
            || input && (!ts.isIdentifier(input.name) || input.dotDotDotToken || input.initializer)) return;
        const [assignment, exit] = field.body.statements;
        if (!ts.isVariableStatement(assignment) || !(assignment.declarationList.flags & ts.NodeFlags.Const)
            || assignment.declarationList.declarations.length !== 1
            || !ts.isReturnStatement(exit) || !exit.expression || !ts.isCallExpression(exit.expression)
            || !ts.isIdentifier(exit.expression.expression) || !nativeMultiFunction(valueSymbol(exit.expression.expression))) return;
        const { name: pattern, initializer: raw } = assignment.declarationList.declarations[0];
        if (!ts.isArrayBindingPattern(pattern) || !raw || !nativeMultiCall(raw) || !ts.isPropertyAccessExpression(raw.expression)
            || raw.expression.name.text !== name || valueSymbol(raw.expression.expression) !== host
            || raw.arguments.length !== field.parameters.length - 1
            || input && (!ts.isIdentifier(raw.arguments[0]) || valueSymbol(raw.arguments[0])?.valueDeclaration !== input)) return;

        const guards = exit.expression.arguments;
        if (pattern.elements.length === 0 || guards.length !== pattern.elements.length) return;
        for (const [index, slot] of pattern.elements.entries()) {
            const guard = guards[index];
            if (!ts.isBindingElement(slot) || slot.initializer || slot.dotDotDotToken || !ts.isIdentifier(slot.name)
                || !canonicalRevealCall(guard) || !ts.isIdentifier(guard.arguments[0])
                || valueSymbol(guard.arguments[0])?.valueDeclaration !== slot) return;
        }
        return { count: guards.length, arity: raw.arguments.length };
    }

    function readableHostOverrides(source) {
        const symbol = valueSymbol(ts.isPropertyAccessExpression(source) ? source.name : source);
        if (symbol?.name !== "readableApi") return;
        let overrides = readableOverrides.get(symbol);
        if (overrides === undefined) {
            overrides = readReadableOverrides(symbol) ?? false;
            readableOverrides.set(symbol, overrides);
        }
        return overrides || undefined;
    }

    function staticMemberName(node) {
        if (node.flags & ts.NodeFlags.OptionalChain) return;
        if (ts.isPropertyAccessExpression(node)) return node.name.text;
        if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
            return node.argumentExpression.text;
        }
    }

    function emitReadableHostProperty(source, name) {
        const overrides = readableHostOverrides(source);
        if (overrides && !overrides.keys.has(name)) {
            emit("property", text(name));
            emit("host-global", "_G");
            return true;
        }

        const namespace = staticMemberName(source);
        if (namespace === undefined) return false;
        const nested = readableHostOverrides(source.expression)?.namespaces.get(namespace);
        if (!nested || nested.has(name)) return false;

        // Keep an escaping namespace as the facade. A direct unguarded lookup has
        // the same host receiver and key as the proven __index fallback.
        emit("property", text(name));
        emit("property", text(namespace));
        emit("host-global", "_G");
        return true;
    }

    function stableReadableArgument(node) {
        return ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)
            || node.kind === K.TrueKeyword || node.kind === K.FalseKeyword || node.kind === K.NullKeyword;
    }

    function emitReadableHostCall(node) {
        const callee = node.expression;
        const name = staticMemberName(callee);
        if (name === undefined) return false;
        const forwarding = readableHostOverrides(callee.expression)?.guardedReads.get(name);
        if (!forwarding || !node.arguments.every(stableReadableArgument)) return false;

        // The facade reads the host member after evaluating the caller's arguments.
        // Use the ordinary dispatch for arguments that can change that member.
        if (forwarding === "optional") {
            emit("call", node.arguments.length + 1);
            emit("global", "wowOptionalReadable");
        } else {
            emit("call", 1);
            emit("global", "wowReadable");
            emit("call", node.arguments.length);
        }
        emit("property", text(name));
        emit("host-global", "_G");
        callArguments(node.arguments);
        return true;
    }

    function readableHostTuple(node) {
        const callee = node.expression;
        const name = staticMemberName(callee);
        if (name === undefined || !node.arguments.every(stableReadableArgument)) return;
        const read = readableHostOverrides(callee.expression)?.guardedTuples.get(name);
        if (read && node.arguments.length === read.arity) return { name, count: read.count };
    }

    function emitReadableTupleRead(node, name) {
        emit("call", node.arguments.length);
        emit("property", text(name));
        emit("host-global", "_G");
        callArguments(node.arguments);
    }

    function bindNativeTuple(names, node, predeclared) {
        const readable = readableHostTuple(node);
        if (readable && names.length <= readable.count) {
            emit(predeclared ? "readable-multi-binding" : "readable-multi-local", ...names);
            return emitReadableTupleRead(node, readable.name);
        }
        emit(predeclared ? "multi-binding" : "multi-local", ...names);
        return call(node, "multi");
    }

    return {
        stableReadableArgument, emitReadableHostCall, bindNativeTuple, readableHostTuple,
        emitReadableHostProperty, emitReadableTupleRead,
    };
}
