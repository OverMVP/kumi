import { recordSpreads } from "./record-spreads.mjs";

export function createStatementEmitter(state, context, analysis, lowering) {
    const {
        capturedVariables, emit, text, nextId, subscriptionGroups, subscriptionRefs,
    } = state;
    const {
        ts, checker, T, releaseAddon, report, K, unsupported, isDevBuild,
    } = context;
    const {
        structuralLuaTable, nativeMultiCall, nativeRecord, knownTuple, nativeArrayReference, denseMultiCall,
        hasNativeMultiReturn, nativeMultiFunction, valueSymbol, numericIndex, tableType, isOwnedRecord,
        collectionReference, arrayOrSetReference, nativeLuaStringCall, nativeMatchIterator, hostGlobal,
        collectionProjection, nativeRouterEntries, nativeLuaIteration, arrayMethod, denseArrayReference,
        luaArrayAbiReference, addonSource, denseValue,
    } = analysis;
    const {
        identifier, functionHasSelf, parameters, body, propertyName, expression, booleanCondition, call,
        bindNativeTuple, callArguments, tableIndex, binding, assignable, returnValue, update, rawTableOperation,
        compoundOperators, compoundAssignment,
    } = lowering;

    function statements(nodes, prelude = []) {
        const executable = nodes.filter(node => !ts.isTypeAliasDeclaration(node) && !ts.isInterfaceDeclaration(node)
            && !(ts.isFunctionDeclaration(node) && !node.body)
            && !(ts.isVariableStatement(node) && (state.scalars.omitted.has(node)
                || recordSpreads(ts, checker, node.getSourceFile()).elided.has(node))));
        const functions = executable.filter(node => ts.isFunctionDeclaration(node) && node.name && node.body && !node.asteriskToken && !node.modifiers?.length);
        const variables = executable.filter(ts.isVariableStatement).flatMap(node =>
            [...node.declarationList.declarations].filter(declaration => functions.length || capturedVariables.has(declaration)));
        const hoisted = functions.length > 0 || variables.length > 0;
        const count = executable.reduce((total, node) => total + (ts.isVariableStatement(node) ? node.declarationList.declarations.length : 1),
            prelude.length + (hoisted ? 1 : 0));
        emit("block", count);
        for (const step of prelude) step();
        if (hoisted) {
            emit("predeclare-locals", ...functions.map(node => identifier(node.name)), ...variables.flatMap(declaration => bindingNames(declaration.name)));
            for (const node of functions) {
                const usesSelf = functionHasSelf(node);
                emit(usesSelf ? "local-function-self" : "local-function", identifier(node.name), ...parameters(node.parameters, usesSelf));
                body(node.body, node.parameters);
            }
        }
        for (const node of executable) if (!functions.includes(node)) statement(node, variables);
    }

    function boundIdentifiers(name) {
        if (ts.isIdentifier(name)) return [name];
        return name.elements.flatMap(element => ts.isBindingElement(element) ? boundIdentifiers(element.name) : []);
    }

    function bindingNames(name) {
        return boundIdentifiers(name).map(identifier);
    }

    function emitBindingPattern(pattern) {
        const tuple = ts.isArrayBindingPattern(pattern);
        emit("pattern-fields", pattern.elements.filter(ts.isBindingElement).length);
        for (const [index, element] of pattern.elements.entries()) {
            if (!ts.isBindingElement(element)) continue;
            if (element.dotDotDotToken) {
                if (!tuple || !ts.isIdentifier(element.name)) unsupported(element, "Nested rest requires a named array binding");
                emit("tuple-rest", index, identifier(element.name));
                continue;
            }
            const key = tuple ? index + 1 : text(propertyName(element.propertyName ?? element.name));
            const nested = !ts.isIdentifier(element.name);
            emit(tuple ? "tuple-field" : "object-field", key, nested ? "-" : identifier(element.name), element.initializer ? 1 : 0);
            if (element.initializer) expression(element.initializer);
            if (nested) emitBindingPattern(element.name);
        }
    }

    function bindObject(pattern, read, own, predeclared = false) {
        if (!pattern.elements.length) unsupported(pattern, "Expected at least one object binding");
        if (pattern.elements.some(element => !ts.isIdentifier(element.name))) {
            const locals = bindingNames(pattern);
            if (!locals.length) unsupported(pattern, "Expected an object result binding");
            emit(predeclared ? "pattern-binding" : "pattern-local", ...locals);
            read();
            emitBindingPattern(pattern);
            return;
        }
        let rest = "-";
        const bindings = pattern.elements.flatMap(element => {
            if (element.dotDotDotToken) {
                const proven = own();
                if (!proven && !structuralLuaTable(pattern)) unsupported(element, "Object rest requires a proven native record");
                rest = identifier(element.name) + (proven ? "" : ":structural");
                return [];
            }
            const name = identifier(element.name);
            return [element.initializer ? `${name}:default` : name, text(propertyName(element.propertyName ?? element.name))];
        });
        emit(predeclared ? "object-binding" : "object-local", rest, ...bindings);
        read();
        for (const element of pattern.elements) if (element.initializer) expression(element.initializer);
    }

    function tupleLocals(pattern) {
        const locals = pattern.elements.map(element => {
            if (ts.isOmittedExpression(element)) return "-";
            if (!ts.isBindingElement(element) || element.dotDotDotToken) unsupported(element);
            return identifier(element.name);
        });
        if (!locals.some(name => name !== "-")) unsupported(pattern, "Expected at least one result binding");
        return locals;
    }

    function compoundTuple(pattern) {
        return pattern.elements.some(element => ts.isBindingElement(element) && (element.dotDotDotToken || !ts.isIdentifier(element.name)));
    }

    function bindTuple(pattern, read, predeclared = false) {
        if (compoundTuple(pattern)) {
            const locals = bindingNames(pattern);
            if (!locals.length) unsupported(pattern, "Expected a tuple result binding");
            emit(predeclared ? "pattern-binding" : "pattern-local", ...locals);
            read();
            emitBindingPattern(pattern);
            return;
        }
        const locals = tupleLocals(pattern);
        const bindings = pattern.elements;
        emit(predeclared ? "tuple-binding" : "tuple-local", ...locals.map((name, index) => bindings[index].initializer ? `${name}:default` : name));
        read();
        for (const element of bindings) if (element.initializer) expression(element.initializer);
    }

    function referencesBinding(node, symbol) {
        if (ts.isTypeNode(node)) return;
        if (ts.isIdentifier(node)) {
            const found = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
                ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
            if (found === symbol) return node;
        }
        return ts.forEachChild(node, child => referencesBinding(child, symbol));
    }

    function multiArrayValue(node) {
        while (ts.isParenthesizedExpression(node)) node = node.expression;
        if (ts.isConditionalExpression(node)) {
            emit("select");
            booleanCondition(node.condition);
            multiArrayValue(node.whenTrue);
            return multiArrayValue(node.whenFalse);
        }
        if (!nativeMultiCall(node)) unsupported(node, "Destructure native multiple results from calls");
        emit("multi-array");
        return call(node, "multi");
    }

    function localDeclaration(declaration, predeclared) {
        const pair = state.resultPairs.declarations.get(declaration);
        if (pair) {
            pair.value = identifier(declaration.name);
            pair.failure = `b${nextId()}`;
            emit("multi-local", pair.value, pair.failure);
            return call(declaration.initializer, "multi");
        }
        const snapshot = state.scalars.snapshots.get(declaration);
        if (snapshot) {
            emit(predeclared ? "assign" : "local", identifier(declaration.name));
            return expression(snapshot);
        }
        const initializer = declaration.initializer;
        if (ts.isObjectBindingPattern(declaration.name)) {
            if (!initializer) unsupported(declaration, "Expected an initialized object binding");
            return bindObject(declaration.name, () => expression(initializer), () => nativeRecord(initializer), predeclared);
        }
        if (ts.isArrayBindingPattern(declaration.name)) {
            if (!initializer) unsupported(declaration, "Array destructuring requires an initializer");
            const bindings = declaration.name.elements;
            const type = checker.getTypeAtLocation(initializer);
            if (type.getProperty("__tstlMultiReturn")) {
                if (!nativeMultiCall(initializer) || compoundTuple(declaration.name) || bindings.some(element => element.initializer)) {
                    return bindTuple(declaration.name, () => multiArrayValue(initializer), predeclared);
                }
                return bindNativeTuple(tupleLocals(declaration.name), initializer, predeclared);
            }
            if (!knownTuple(type) && !nativeArrayReference(initializer)) unsupported(declaration, "Array destructuring requires a native tuple or sequence");
            return bindTuple(declaration.name, () => expression(initializer), predeclared);
        }
        const name = identifier(declaration.name);
        const capturesSelf = !predeclared && initializer && referencesBinding(initializer, checker.getSymbolAtLocation(declaration.name));
        emit(predeclared ? "assign" : capturesSelf ? "local-initializer" : "local", name);
        if (initializer && declaration.parent.flags & ts.NodeFlags.Const && denseMultiCall(initializer)) {
            emit("multi-array");
            return call(initializer, "multi");
        }
        if (initializer) return expression(initializer);
        emit("literal", "nil");
    }

    function assignTuple(node) {
        const source = node.right;
        const type = checker.getTypeAtLocation(source);
        const nativeCall = ts.isCallExpression(source) && !(source.flags & ts.NodeFlags.OptionalChain)
            && hasNativeMultiReturn(source, type);
        const targets = node.left.elements;
        const marker = nativeCall && ts.isIdentifier(source.expression) && nativeMultiFunction(valueSymbol(source.expression));
        if (targets.some(element => !ts.isOmittedExpression(element) && !ts.isIdentifier(element))) {
            const values = targets.map(target => ts.isOmittedExpression(target) ? "-" : `b${nextId()}`);
            emit("scoped-block");
            emit("block", 1 + values.filter(name => name !== "-").length);
            const tuple = nativeCall ? undefined : `b${nextId()}`;
            if (nativeCall) {
                emit("multi-local", ...values);
                if (marker) {
                    emit("multi-list", source.arguments.length);
                    callArguments(source.arguments);
                } else call(source, "multi");
            } else {
                if (!knownTuple(type) && !nativeArrayReference(source)) unsupported(source, "Tuple assignment requires a native tuple or sequence");
                emit("local", tuple);
                expression(source);
            }
            for (const [index, target] of targets.entries()) {
                if (ts.isOmittedExpression(target)) continue;
                if (ts.isIdentifier(target)) emit("assign", identifier(target));
                else if (ts.isPropertyAccessExpression(target) && !(target.flags & ts.NodeFlags.OptionalChain)) {
                    emit("write", text(target.name.text));
                    expression(target.expression);
                } else if (ts.isElementAccessExpression(target) && !(target.flags & ts.NodeFlags.OptionalChain)) {
                    if (nativeArrayReference(target.expression)) {
                        emit("lua-array-write");
                        expression(target.expression);
                        numericIndex(target.argumentExpression);
                    } else {
                        emit("table-write");
                        tableIndex(target);
                    }
                } else unsupported(target, "Expected a local or table field in a tuple assignment");
                if (nativeCall) emit("ref", values[index]);
                else {
                    emit("array-index");
                    emit("ref", tuple);
                    emit("number", index);
                }
            }
            return;
        }
        const names = targets.map(element => ts.isOmittedExpression(element) ? "-" : identifier(element));
        const locals = names.filter(name => name !== "-");
        if (!locals.length || new Set(locals).size !== locals.length) {
            unsupported(node.left, "Tuple assignment requires distinct local targets");
        }
        if (nativeCall && !marker) {
            return bindNativeTuple(names, source, true);
        }
        if (nativeCall || ts.isArrayLiteralExpression(source) && source.elements.every(element => !ts.isSpreadElement(element))) {
            const values = nativeCall ? source.arguments : source.elements;
            emit("multi-binding", ...names);
            emit("multi-list", values.length);
            for (const value of values) {
                if (ts.isOmittedExpression(value)) emit("literal", "nil");
                else expression(value);
            }
            return;
        }
        if (!knownTuple(type) && !nativeArrayReference(source)) unsupported(source, "Tuple assignment requires a native tuple or sequence");
        emit("tuple-binding", ...names);
        return expression(source);
    }

    function assignObject(node) {
        if (!tableType(checker.getTypeAtLocation(node.right))) unsupported(node.right, "Object assignment requires a table");
        const source = `b${nextId()}`;
        emit("scoped-block");
        emit("block", node.left.properties.length + 1);
        emit("local", source);
        expression(node.right);
        for (const property of node.left.properties) {
            const target = ts.isPropertyAssignment(property) ? property.initializer
                : ts.isShorthandPropertyAssignment(property) && !property.objectAssignmentInitializer ? property.name : undefined;
            if (!target) unsupported(property, "Object assignment requires a named field and an assignable target");
            emit("effect-value");
            emit("assignment");
            if (ts.isShorthandPropertyAssignment(property)) {
                emit("target-local", binding(checker.getShorthandAssignmentValueSymbol(property), target));
            } else assignable(target);
            emit("property", text(propertyName(property.name)));
            emit("ref", source);
        }
    }

    function protectedAncestor(node) {
        for (let child = node, parent = node.parent; parent && !ts.isFunctionLike(parent); child = parent, parent = parent.parent) {
            if (ts.isTryStatement(parent) && (child === parent.tryBlock || child === parent.catchClause)) return parent;
        }
    }

    function protectedBlockControl(block) {
        let returns = 0;
        function inspect(node) {
            if (ts.isFunctionLike(node)) return;
            if (ts.isReturnStatement(node)) {
                returns = Math.max(returns, node.expression ? 2 : 1);
                return;
            }
            if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
                if (node.label) return node;
                for (let parent = node.parent; parent !== block; parent = parent.parent) {
                    if (ts.isIterationStatement(parent, false) || ts.isBreakStatement(node) && ts.isSwitchStatement(parent)) return;
                }
                return node;
            }
            return ts.forEachChild(node, inspect);
        }
        const invalid = inspect(block);
        return { returns, invalid };
    }

    function nativeIteratorBindings(pattern, prelude) {
        return pattern.elements.map(element => {
            if (ts.isOmittedExpression(element)) return "-";
            if (element.dotDotDotToken || element.initializer) unsupported(element, "Native iterator bindings require fixed slots");
            const { name } = element;
            if (ts.isIdentifier(name)) return identifier(name);
            const type = checker.getTypeAtLocation(name);
            const temporary = `b${nextId()}`;
            const read = () => emit("ref", temporary);
            if (ts.isArrayBindingPattern(name) && (knownTuple(type) || nativeArrayReference(name))) prelude.push(() => bindTuple(name, read));
            else if (ts.isObjectBindingPattern(name) && tableType(type)) prelude.push(() => bindObject(name, read, () => isOwnedRecord(type)));
            else unsupported(name, "A nested iterator binding requires a native tuple or table");
            return temporary;
        });
    }

    function forOf(node) {
        const kind = collectionReference(node.expression);
        const multiItems = denseMultiCall(node.expression);
        const array = multiItems || nativeArrayReference(node.expression) || knownTuple(checker.getTypeAtLocation(node.expression));
        const arrayOrSet = arrayOrSetReference(node.expression);
        const iterator = nativeLuaStringCall(node.expression, "gmatch") || nativeMatchIterator(node.expression);
        const rawPairs = ts.isCallExpression(node.expression) && ts.isIdentifier(node.expression.expression)
            && node.expression.expression.text === "pairs" && hostGlobal(valueSymbol(node.expression.expression));
        const projection = collectionProjection(node.expression);
        const routerEntries = nativeRouterEntries(node.expression);
        const rawIteration = nativeLuaIteration(node.expression);
        const arrayEntries = ts.isCallExpression(node.expression) && ts.isPropertyAccessExpression(node.expression.expression)
            && !node.expression.arguments.length && !(node.expression.flags & ts.NodeFlags.OptionalChain)
            && arrayMethod(checker.getResolvedSignature(node.expression)?.getDeclaration()) === "entries"
            && (denseArrayReference(node.expression.expression.expression) || luaArrayAbiReference(node.expression.expression.expression))
            ? node.expression.expression.expression : undefined;
        if ((!kind && !array && !arrayOrSet && !iterator && !rawPairs && !projection && !rawIteration && !arrayEntries && !routerEntries)
            || kind === "weakmap"
            || node.awaitModifier || !ts.isVariableDeclarationList(node.initializer)
            || !(node.initializer.flags & ts.NodeFlags.Const) || node.initializer.declarations.length !== 1) {
            unsupported(node, "Iteration currently requires a native collection and a const binding");
        }
        const [{ name }] = node.initializer.declarations;
        const continued = hasContinue(node.statement) ? 1 : 0;
        let prelude = [];
        if (iterator) {
            if (ts.isIdentifier(name)) emit("for-native-values", continued, identifier(name));
            else if (ts.isArrayBindingPattern(name) && name.elements.length && hasNativeMultiReturn(name, checker.getTypeAtLocation(name))) {
                emit("for-native-values", continued, ...nativeIteratorBindings(name, prelude));
            } else unsupported(name, "String captures require a direct iterator binding");
        } else if (rawPairs) {
            if (!ts.isArrayBindingPattern(name) || name.elements.length > 2 || name.elements.some(element => element.initializer)) {
                unsupported(name, "Native pairs require direct key and value bindings");
            }
            const bindings = nativeIteratorBindings(name, prelude);
            emit("for-native-values", continued, ...(bindings.length ? bindings : ["-"]));
        } else if (rawIteration === "iterator") {
            if (ts.isArrayBindingPattern(name)) {
                if (!name.elements.length || name.elements.some(element => element.initializer)
                    || !hasNativeMultiReturn(name, checker.getTypeAtLocation(name))) {
                    unsupported(name, "A Lua iterator requires direct multiple-result bindings");
                }
                emit("for-native-values", continued, ...nativeIteratorBindings(name, prelude));
            } else if (ts.isIdentifier(name) && !hasNativeMultiReturn(name, checker.getTypeAtLocation(name))) {
                emit("for-native-values", continued, identifier(name));
            } else unsupported(name, "Bind the native iterator result directly");
        } else if (rawIteration === "pairs" || rawIteration === "keys") {
            if (rawIteration === "keys" && ts.isIdentifier(name)) emit("for-raw-table", continued, identifier(name));
            else if (rawIteration === "pairs" && ts.isArrayBindingPattern(name) && name.elements.length > 0 && name.elements.length <= 2
                && !name.elements.some(element => element.initializer)) {
                emit("for-raw-table", continued, ...nativeIteratorBindings(name, prelude));
            }
            else unsupported(name, "Lua table iteration requires direct key and value bindings");
        } else if (routerEntries) {
            if (ts.isIdentifier(name)) emit("for-map-entry-record", continued, identifier(name));
            else if (ts.isArrayBindingPattern(name) && name.elements.length > 0 && name.elements.length <= 2) {
                emit("for-map-entries", continued, ...nativeIteratorBindings(name, prelude));
            } else unsupported(name, "Router entry iteration requires a tuple or named binding");
        } else if (projection) {
            if (ts.isIdentifier(name)) {
                if (projection.field === "key") emit("for-collection", continued, identifier(name));
                else emit("for-collection", continued, "-", identifier(name));
            } else if (ts.isObjectBindingPattern(name) && tableType(checker.getTypeAtLocation(name))) {
                const item = `b${nextId()}`;
                if (projection.field === "key") emit("for-collection", continued, item);
                else emit("for-collection", continued, "-", item);
                prelude = [() => bindObject(name, () => emit("ref", item), () => isOwnedRecord(checker.getTypeAtLocation(name)))];
            } else unsupported(name, "Expected an identifier or object binding for a Map key or value");
        } else if (arrayEntries) {
            if (!ts.isArrayBindingPattern(name) || !name.elements.length || name.elements.length > 2 || name.elements.some(element => element.initializer)) {
                unsupported(name, "Array entries require direct index and item bindings");
            }
            const [index, item = "-"] = nativeIteratorBindings(name, prelude);
            emit("for-array-entries", continued, index, item);
        } else if (arrayOrSet) {
            emit("for-array-or-set", continued, identifier(name));
        } else if (array) {
            if (ts.isIdentifier(name)) emit("for-array", continued, identifier(name));
            else if (ts.isObjectBindingPattern(name)) {
                const element = checker.getIndexTypeOfType(checker.getTypeAtLocation(node.expression), ts.IndexKind.Number);
                if (!element || !tableType(element)) unsupported(name, "Array object bindings require table items");
                const item = `b${nextId()}`;
                emit("for-array", continued, item);
                prelude = [() => bindObject(name, () => emit("ref", item), () => isOwnedRecord(element))];
            }
            else if ((denseArrayReference(node.expression) || luaArrayAbiReference(node.expression)) && ts.isArrayBindingPattern(name)) {
                const element = checker.getIndexTypeOfType(checker.getTypeAtLocation(node.expression), ts.IndexKind.Number);
                if (!element || !knownTuple(element)) unsupported(name, "Array loop destructuring requires tuple items");
                if (compoundTuple(name) || name.elements.some(binding => binding.initializer)) {
                    const item = `b${nextId()}`;
                    emit("for-array", continued, item);
                    prelude = [() => bindTuple(name, () => emit("ref", item))];
                } else emit("for-array-tuple", continued, ...tupleLocals(name));
            } else unsupported(name);
        } else if (kind === "set") emit("for-collection", continued, identifier(name));
        else {
            if (!ts.isArrayBindingPattern(name) || !name.elements.length || name.elements.length > 2) {
                unsupported(name, "A Map loop requires a key binding or key and value bindings");
            }
            emit("for-collection", continued, ...nativeIteratorBindings(name, prelude));
        }
        if (rawPairs || rawIteration === "iterator" && ts.isCallExpression(node.expression)) {
            emit("iterator-call");
            call(node.expression, "iterator");
        } else if (multiItems) {
            emit("multi-array");
            call(node.expression, "multi");
        } else expression(projection?.source ?? arrayEntries ?? node.expression);
        const block = node.statement;
        statements(ts.isBlock(block) ? block.statements : [block], prelude);
    }

    function hasContinue(node) {
        if (ts.isContinueStatement(node)) return !node.label;
        if (ts.isFunctionLike(node) || ts.isIterationStatement(node, false)) return false;
        return ts.forEachChild(node, child => hasContinue(child) || undefined) === true;
    }

    function forIn(node) {
        const [binding] = ts.isVariableDeclarationList(node.initializer) ? node.initializer.declarations : [];
        if (!binding || node.initializer.declarations.length !== 1 || !(node.initializer.flags & ts.NodeFlags.BlockScoped)
            || !ts.isIdentifier(binding.name) || !structuralLuaTable(node.expression) || collectionReference(node.expression)) {
            unsupported(node, "Key iteration requires a Lua table and a local identifier");
        }
        emit("for-raw-table", hasContinue(node.statement) ? 1 : 0, identifier(binding.name));
        expression(node.expression);
        body(node.statement);
    }

    function nativeSwitch(node) {
        function breaksSwitch(child) {
            if (ts.isBreakStatement(child)) return child.label === undefined;
            if (ts.isFunctionLike(child) || ts.isIterationStatement(child, false) || ts.isSwitchStatement(child)) return false;
            return ts.forEachChild(child, nested => breaksSwitch(nested) || undefined) === true;
        }
        function switchArm(arm) {
            if (arm.breakable) {
                emit("block", 1);
                emit("breakable-block");
            }
            statements(arm.body);
        }
        const arms = node.caseBlock.clauses;
        let fallback;
        const cases = [];
        let labels = [];
        for (const arm of arms) {
            if (ts.isCaseClause(arm)) {
                labels.push(arm.expression);
                if (arm.statements.length === 0) continue;
            } else if (labels.length) {
                unsupported(arm, "A grouped native switch case cannot fall through to default");
            }
            const last = arm.statements.at(-1);
            const terminal = last && (ts.isBlock(last) ? last.statements.at(-1) : last);
            const endsInBreak = last && ts.isBreakStatement(last) && !last.label;
            const body = endsInBreak ? arm.statements.slice(0, -1) : arm.statements;
            const terminates = terminal && (ts.isReturnStatement(terminal) || ts.isBreakStatement(terminal) && !terminal.label);
            const breakable = body.some(breaksSwitch);
            if ((!terminates && arm !== arms.at(-1)) || breakable && body.some(hasContinue)
                || body.some(child => ts.isVariableStatement(child) || ts.isFunctionDeclaration(child) || ts.isClassDeclaration(child))) {
                unsupported(arm, "Native switch requires terminal arms with block-scoped declarations");
            }
            if (ts.isCaseClause(arm)) {
                cases.push({ labels, body, breakable });
                labels = [];
            } else fallback = { body, breakable };
        }
        if (labels.length) cases.push({ labels, body: [] });
        emit("switch", cases.length, fallback === undefined ? 0 : 1);
        expression(node.expression);
        for (const arm of cases) {
            emit("case", ...arm.labels.map(label => {
                const type = checker.getTypeAtLocation(label);
                const alternatives = type.isUnion() ? type.types : [type];
                const scalars = T.StringLike | T.NumberLike | T.BooleanLike | T.Undefined | T.Null;
                return alternatives.every(value => value.flags & scalars) ? "value" : "identity";
            }));
            for (const label of arm.labels) expression(label);
            switchArm(arm);
        }
        if (fallback) switchArm(fallback);
    }

    function forClassic(node) {
        const declarations = node.initializer;
        const continued = hasContinue(node.statement) ? 1 : 0;
        if (!declarations) {
            emit(node.incrementor ? "for-existing" : "while", continued);
        } else {
            if (!ts.isVariableDeclarationList(declarations) || !(declarations.flags & ts.NodeFlags.Let)
                || declarations.declarations.length !== 1 || !declarations.declarations[0].initializer) {
                unsupported(node, "A classic for loop requires one initialized let binding");
            }
            const [{ name, initializer }] = declarations.declarations;
            emit("for-classic", continued, identifier(name));
            expression(initializer);
        }
        if (node.condition) booleanCondition(node.condition);
        else emit("literal", "true");
        body(node.statement);
        if (!declarations && !node.incrementor) return;
        emit("block", node.incrementor ? 1 : 0);
        if (node.incrementor) {
            emit("effect-value");
            expression(node.incrementor);
        }
    }

    function statement(node, predeclared = []) {
        if (ts.isBlock(node)) {
            emit("scoped-block");
            return body(node);
        }
        if (ts.isReturnStatement(node)) {
            let parent = node.parent;
            while (parent && !ts.isFunctionLike(parent)) parent = parent.parent;
            if (protectedAncestor(node)) {
                if (parent && ts.isConstructorDeclaration(parent)) unsupported(node, "Protected constructor returns are unsupported");
                if (!node.expression) return emit("try-exit");
                if (hasNativeMultiReturn(node.expression, checker.getTypeAtLocation(node.expression))) {
                    unsupported(node, "Protected multiple-result returns are unsupported");
                }
                emit("try-return");
                return expression(node.expression);
            }
            if (parent && ts.isConstructorDeclaration(parent)) {
                if (node.expression) unsupported(node, "Constructors returning a replacement instance are unsupported");
                emit("return");
                return emit("self");
            }
            return returnValue(node.expression, parent);
        }
        if (ts.isThrowStatement(node)) {
            emit("raise");
            return expression(node.expression);
        }
        if (ts.isTryStatement(node)) {
            const { tryBlock, catchClause, finallyBlock } = node;
            const attempted = protectedBlockControl(tryBlock);
            const caught = catchClause && protectedBlockControl(catchClause.block);
            const invalid = attempted.invalid ?? caught?.invalid;
            if (invalid) unsupported(invalid, "Protected blocks require local loop control");
            const catchName = catchClause?.variableDeclaration?.name;
            emit("try", catchClause ? 1 : 0, catchName ? identifier(catchName) : "-", finallyBlock ? 1 : 0,
                Math.max(attempted.returns, caught?.returns ?? 0), protectedAncestor(node) ? 1 : 0);
            body(tryBlock);
            if (catchClause) body(catchClause.block);
            if (finallyBlock) body(finallyBlock);
            return;
        }
        if (ts.isIfStatement(node)) {
            if (isDevBuild(node.expression)) {
                const branch = releaseAddon ? node.elseStatement : node.thenStatement;
                emit("scoped-block");
                return branch ? body(branch) : statements([]);
            }
            emit("if", node.elseStatement ? 1 : 0);
            booleanCondition(node.expression);
            body(node.thenStatement);
            if (node.elseStatement) body(node.elseStatement);
            return;
        }
        if (ts.isVariableStatement(node) && !node.modifiers?.length && node.declarationList.flags & ts.NodeFlags.BlockScoped) {
            for (const declaration of node.declarationList.declarations) localDeclaration(declaration, predeclared.includes(declaration));
            return;
        }
        if (ts.isForOfStatement(node)) return forOf(node);
        if (ts.isForInStatement(node)) return forIn(node);
        if (ts.isForStatement(node)) return forClassic(node);
        if (ts.isWhileStatement(node)) {
            emit("while", hasContinue(node.statement) ? 1 : 0);
            booleanCondition(node.expression);
            return body(node.statement);
        }
        if (ts.isDoStatement(node)) {
            emit("do-while", hasContinue(node.statement) ? 1 : 0);
            body(node.statement);
            return booleanCondition(node.expression);
        }
        if (ts.isBreakStatement(node) && !node.label) return emit("break");
        if (ts.isContinueStatement(node) && !node.label) return emit("continue");
        if (ts.isSwitchStatement(node)) return nativeSwitch(node);
        if (ts.isExpressionStatement(node)) {
            const group = subscriptionGroups.get(node);
            if (group) {
                emit("scoped-block");
                emit("block", group.length + 1);
                for (const arrow of group) {
                    const name = `b${nextId()}`;
                    emit("local", name);
                    expression(arrow);
                    subscriptionRefs.set(arrow, name);
                    report?.batch(arrow, 0, "event");
                    report?.resolved(arrow, "subscription");
                }
            }
            let value = node.expression;
            while (ts.isParenthesizedExpression(value)) value = value.expression;
            if (ts.isVoidExpression(value) || ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value)) {
                emit("effect-value");
                return expression(ts.isVoidExpression(value) ? value.expression : value);
            }
            if (ts.isDeleteExpression(value)) {
                const target = value.expression;
                if (ts.isPropertyAccessExpression(target) && !(target.flags & ts.NodeFlags.OptionalChain)
                    && tableType(checker.getTypeAtLocation(target.expression)) && !collectionReference(target.expression)
                    && !nativeArrayReference(target.expression)) {
                    emit("write", text(target.name.text));
                    expression(target.expression);
                    return emit("literal", "nil");
                }
                if (!ts.isElementAccessExpression(target) || target.flags & ts.NodeFlags.OptionalChain) {
                    unsupported(value, "Delete requires a direct Lua table or array slot");
                }
                if (nativeArrayReference(target.expression)) {
                    emit("lua-array-write");
                    expression(target.expression);
                    numericIndex(target.argumentExpression);
                } else {
                    emit("table-write");
                    tableIndex(target);
                }
                return emit("literal", "nil");
            }
            if ((ts.isPrefixUnaryExpression(value) || ts.isPostfixUnaryExpression(value))
                && (value.operator === K.PlusPlusToken || value.operator === K.MinusMinusToken)) {
                emit("effect-value");
                return update(value);
            }
            if (ts.isCallExpression(value)) {
                if (rawTableOperation(value, checker.getResolvedSignature(value)?.getDeclaration(), true)) return;
                emit("effect");
                return call(value, "discard");
            }
            if (ts.isBinaryExpression(value) && compoundOperators.has(value.operatorToken.kind)) {
                emit("effect-value");
                return compoundAssignment(value);
            }
            if (ts.isBinaryExpression(value) && value.operatorToken.kind === K.QuestionQuestionEqualsToken && ts.isIdentifier(value.left)) {
                emit("nil-assign", identifier(value.left));
                return expression(value.right);
            }
            if (ts.isBinaryExpression(value) && [K.QuestionQuestionEqualsToken, K.BarBarEqualsToken, K.AmpersandAmpersandEqualsToken]
                .includes(value.operatorToken.kind)) {
                emit("effect-value");
                return expression(value);
            }
            if (ts.isBinaryExpression(value) && value.operatorToken.kind === K.EqualsToken) {
                if (ts.isArrayLiteralExpression(value.left)) return assignTuple(value);
                if (ts.isObjectLiteralExpression(value.left)) return assignObject(value);
                if (ts.isPropertyAccessExpression(value.left) && value.left.name.text === "length"
                    && !(value.left.flags & ts.NodeFlags.OptionalChain)
                    && (denseArrayReference(value.left.expression) || addonSource(node) && ts.isNumericLiteral(value.right)
                        && Number(value.right.text) === 0 && luaArrayAbiReference(value.left.expression))) {
                    emit("array-trim");
                    expression(value.left.expression);
                    return numericIndex(value.right);
                }
                if (ts.isElementAccessExpression(value.left) && !(value.left.flags & ts.NodeFlags.OptionalChain)
                    && denseArrayReference(value.left.expression)) {
                    denseValue(value.right);
                    emit("array-write");
                    expression(value.left.expression);
                    numericIndex(value.left.argumentExpression);
                    return expression(value.right);
                }
                if (ts.isElementAccessExpression(value.left) && !(value.left.flags & ts.NodeFlags.OptionalChain)
                    && (nativeArrayReference(value.left.expression) || knownTuple(checker.getTypeAtLocation(value.left.expression)))) {
                    emit("lua-array-write");
                    expression(value.left.expression);
                    numericIndex(value.left.argumentExpression);
                    return expression(value.right);
                }
                if (ts.isElementAccessExpression(value.left) && !(value.left.flags & ts.NodeFlags.OptionalChain)) {
                    emit("table-write");
                    tableIndex(value.left);
                    return expression(value.right);
                }
                if (ts.isIdentifier(value.left)) emit("assign", identifier(value.left));
                else if (ts.isPropertyAccessExpression(value.left) && !(value.left.flags & ts.NodeFlags.OptionalChain)) {
                    if (collectionReference(value.left.expression)) unsupported(value.left, "Native collections do not accept property writes");
                    if (value.left.name.text === "length" && nativeArrayReference(value.left.expression)) unsupported(value.left, "Only dense arrays can change length");
                    emit("write", text(value.left.name.text));
                    expression(value.left.expression);
                } else unsupported(value.left, "Assignment requires a local variable or a named property");
                return expression(value.right);
            }
        }
        unsupported(node);
    }

    return {
        statements, bindObject, bindTuple, referencesBinding, boundIdentifiers, localDeclaration, statement,
    };
}
