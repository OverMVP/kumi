export function createExpressionEmitter(state, compiler, types, emitters) {
    const { subscriptionRefs, emit, text } = state;
    const {
        ts, K, T, checker, program, addon, releaseAddon, moduleMarker, isDevBuild, unsupported,
    } = compiler;
    const {
        nativeBase, knownString, addonMethodUsesSelf, objectMethodHasSelf, functionHasSelf, standardMember,
        valueSymbol, rawTableMember, classMethodUsesSelf, nativeArrayReference, tableType, knownTuple,
        numericIndex, nativeMultiCall, readableHostTuple, addonSource, rawTableConstruction,
        collectionConstructor, collectionReference, denseType, denseArrayReference, luaArrayAbiReference,
        knownPresent, nativeClass, collectionSnapshot, denseMultiCall, denseValue, recordKey, arrowReceivesSelf,
        luaAlwaysTruthy, luaTruthValue, luaNullishOr, luaValueFacts, luaValueIsNotClass, knownNumber,
        stringOrNumber,
    } = types;
    const {
        jsx, reference, optionalChain, emitReadableHostProperty, tableIndex, emitReadableTupleRead, call,
        callArguments, spreadCollection, objectFields, propertyName, nativeSpread, objectMethod, parameters,
        referencesBinding, binding, body, parameterPrelude, returnValue, booleanCondition, assignable,
        compoundOperators, compoundAssignment, numberOperand, update,
    } = emitters;

    function expression(node) {
        if (subscriptionRefs.has(node)) return emit("ref", subscriptionRefs.get(node));
        if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return jsx(node);
        if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)
            || ts.isSatisfiesExpression(node)) return expression(node.expression);
        if (node.kind === K.TrueKeyword || node.kind === K.FalseKeyword) {
            if (releaseAddon && ts.isVariableDeclaration(node.parent) && isDevBuild(node.parent.name)) return emit("literal", "false");
            return emit("literal", node.kind === K.TrueKeyword ? "true" : "false");
        }
        if (node.kind === K.NullKeyword) return emit("literal", "nil");
        if (ts.isNumericLiteral(node)) return emit("number", Number(node.text));
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return emit("string", text(node.text));
        if (ts.isTemplateExpression(node)) {
            emit("template", node.templateSpans.length, text(node.head.text));
            for (const span of node.templateSpans) {
                const type = nativeBase(checker.getTypeAtLocation(span.expression));
                const alternatives = type.isUnion() ? type.types : [type];
                if (!alternatives.every(value => value.flags & (T.StringLike | T.NumberLike | T.BooleanLike))) {
                    unsupported(span.expression, "Template substitutions require a known string, number or boolean");
                }
                emit("template-part", knownString(type) ? "string" : "scalar", text(span.literal.text));
                expression(span.expression);
            }
            return;
        }
        if (node.kind === K.ThisKeyword) {
            let parent = node.parent;
            while (parent && !ts.isSourceFile(parent)) {
                if (ts.isClassElement(parent) && ts.isClassDeclaration(parent.parent)) {
                    const receiver = parent.parameters?.[0];
                    const explicit = receiver && ts.isIdentifier(receiver.name) && receiver.name.text === "this";
                    if (explicit ? receiver.type?.kind === K.VoidKeyword : addonMethodUsesSelf(parent, parent) === false) {
                        return emit("literal", "nil");
                    }
                    return emit("self");
                }
                if (ts.isMethodDeclaration(parent) && ts.isObjectLiteralExpression(parent.parent) && objectMethodHasSelf(parent)) {
                    return emit("self");
                }
                if ((ts.isFunctionExpression(parent) || ts.isFunctionDeclaration(parent)) && functionHasSelf(parent)) return emit("self");
                if (ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent) || ts.isMethodDeclaration(parent)) break;
                parent = parent.parent;
            }
            unsupported(node, "This expression requires a native receiver");
        }
        if (ts.isIdentifier(node)) {
            const pair = state.resultPairs.failures.get(node);
            if (pair) return emit("ref", pair.failure);
            const symbol = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
                ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
            if (node.text === "undefined" && !symbol?.declarations?.length) return emit("literal", "nil");
            return reference(symbol, node);
        }
        if (ts.isPropertyAccessExpression(node)) {
            const pair = state.resultPairs.reads.get(node);
            if (pair) {
                if (node.name.text === "value") return emit("ref", pair.value);
                if (node.name.text === "ok") {
                    emit("binary", "==");
                    emit("ref", pair.failure);
                    return emit("literal", "nil");
                }
                emit("property", text(node.name.text));
                return emit("ref", pair.failure);
            }
            const read = state.scalars.reads.get(node);
            if (read) {
                if (read.slot) return reference(checker.getSymbolAtLocation(read.slot), read.slot);
                if (read.value) return expression(read.value);
                emit("property", text(read.key));
                return expression(read.spreadSource);
            }
            if (standardMember(node, "Math", "PI")) return emit("global", "math.pi");
            if (standardMember(node, "Number", "NaN")) return emit("literal", "nan");
            if (standardMember(node, "Number", "POSITIVE_INFINITY")) return emit("global", "math.huge");
            if (standardMember(node, "Number", "NEGATIVE_INFINITY")) return emit("literal", "-inf");
            for (const name of ["MAX_SAFE_INTEGER", "MIN_SAFE_INTEGER", "EPSILON", "MAX_VALUE", "MIN_VALUE"]) {
                if (standardMember(node, "Number", name)) return emit("number", String(Number[name]));
            }
            if (node.flags & ts.NodeFlags.OptionalChain && (!node.questionDotToken || node.expression.flags & ts.NodeFlags.OptionalChain)) {
                return optionalChain(node);
            }
            const symbol = valueSymbol(node.name);
            if (moduleMarker(symbol)) unsupported(node, "Kumi module declaration must be lowered before linking");
            const member = symbol?.valueDeclaration;
            if (rawTableMember(member)) unsupported(node, "A Lua table operation requires its receiver at the call site");
            if (classMethodUsesSelf(member)) {
                unsupported(node, "A class method requires its receiver at the call site");
            }
            if (node.name.text === "length") {
                const type = checker.getTypeAtLocation(node.expression);
                if (knownString(type) && !(node.flags & ts.NodeFlags.OptionalChain)) {
                    emit("string-length");
                    return expression(node.expression);
                }
                if (nativeArrayReference(node.expression)) {
                    if (node.flags & ts.NodeFlags.OptionalChain && !node.questionDotToken) unsupported(node);
                    emit(node.questionDotToken ? "optional-length" : "array-length");
                    return expression(node.expression);
                }
                if (checker.isArrayType(type) || checker.isTupleType(type)) unsupported(node, "Array length requires a proven dense representation");
            }
            if (node.flags & ts.NodeFlags.OptionalChain) {
                const type = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
                if (!node.questionDotToken || !tableType(type)) {
                    unsupported(node, "Optional access requires a table or undefined");
                }
                emit("optional-property", text(node.name.text));
            } else {
                if (emitReadableHostProperty(node.expression, node.name.text)) return;
                emit("property", text(node.name.text));
            }
            return expression(node.expression);
        }
        if (ts.isElementAccessExpression(node) && node.flags & ts.NodeFlags.OptionalChain
            && (!node.questionDotToken || node.expression.flags & ts.NodeFlags.OptionalChain)) return optionalChain(node);
        if (ts.isElementAccessExpression(node) && node.questionDotToken) {
            if (nativeArrayReference(node.expression) || knownTuple(checker.getNonNullableType(checker.getTypeAtLocation(node.expression)))) {
                emit("optional-array-index");
                expression(node.expression);
                return numericIndex(node.argumentExpression);
            }
            emit("optional-index");
            return tableIndex(node, true);
        }
        if (ts.isElementAccessExpression(node) && !(node.flags & ts.NodeFlags.OptionalChain)) {
            const source = node.expression;
            if (ts.isStringLiteralLike(node.argumentExpression) && emitReadableHostProperty(source, node.argumentExpression.text)) return;
            if (knownString(checker.getTypeAtLocation(source))) {
                emit("call", 2);
                emit("global", "byteAt");
                expression(source);
                return numericIndex(node.argumentExpression);
            }
            if (nativeMultiCall(source)) {
                const index = node.argumentExpression;
                if (ts.isNumericLiteral(index) && Number.isSafeInteger(Number(index.text)) && Number(index.text) < 1000) {
                    const offset = Number(index.text) + 1;
                    const readable = readableHostTuple(source);
                    const guard = ["wowReadable", "wowReadableSecond", "wowReadableThird"][offset - 1];
                    if (readable && offset <= readable.count && guard !== undefined) {
                        emit("call", 1);
                        emit("global", guard);
                        emit("spread-native");
                        return emitReadableTupleRead(source, readable.name);
                    }
                    emit("multi-slot", offset);
                    return call(source, "multi");
                }
                emit("array-index");
                emit("multi-array");
                call(source, "multi");
                return numericIndex(index);
            }
            if (nativeArrayReference(node.expression) || knownTuple(checker.getTypeAtLocation(node.expression))) {
                emit("array-index");
                expression(node.expression);
                return numericIndex(node.argumentExpression);
            }
            emit("table-index");
            return tableIndex(node);
        }
        if (ts.isCallExpression(node)) {
            if (addonSource(node) && nativeMultiCall(node)) {
                emit("multi-array");
                return call(node, "multi");
            }
            return call(node);
        }
        if (ts.isNewExpression(node)) {
            if (ts.isIdentifier(node.expression)) {
                const symbol = valueSymbol(node.expression);
                if (symbol?.name === "Error" && symbol.declarations?.some(declaration => program.isSourceFileDefaultLibrary(declaration.getSourceFile()))) {
                    const args = node.arguments ?? [];
                    if (args.length > 1 || args.some(ts.isSpreadElement)) unsupported(node, "Error construction accepts one message");
                    emit("error-value");
                    if (args.length) expression(args[0]);
                    else emit("literal", "nil");
                    return;
                }
            }
            if (rawTableConstruction(node)) {
                if (node.arguments?.length) unsupported(node, "Lua tables only support empty construction");
                return emit("object", 0);
            }
            const collection = collectionConstructor(node);
            if (collection && !node.arguments?.length) return emit("collection", collection);
            if (collection && node.arguments?.length === 1) {
                const [source] = node.arguments;
                const type = checker.getTypeAtLocation(source);
                if ((collection === "map" || collection === "set") && collectionReference(source) === collection) {
                    emit("collection-init", collection === "map" ? "copyMap" : "copySet");
                    return expression(source);
                }
                if (collection === "map" && nativeArrayReference(source)) {
                    const item = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
                    if (!item || !knownTuple(item)) unsupported(source, "A native Map initializer requires key and value tuples");
                    denseType(source, item);
                    emit("collection-init", "mapFromArray");
                    return expression(source);
                }
                if (collection === "set" && (denseArrayReference(source) || luaArrayAbiReference(source) || knownTuple(type))) {
                    const item = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
                    if (!item) unsupported(source, "A native Set initializer requires a known element type");
                    if (!knownPresent(item) && addonSource(node) && luaArrayAbiReference(source)) {
                        emit("collection-init", "setFromLuaArray");
                        return expression(source);
                    }
                    if (!ts.isCallExpression(source) || !standardMember(source.expression, "Object", "values")) denseType(source, item);
                    emit("collection-init", "setFromArray");
                    return expression(source);
                }
                unsupported(source, "Collection initialization requires a proven native collection or dense sequence");
            }
            if (nativeClass(node.expression)) {
                emit("call", node.arguments?.length ?? 0);
                expression(node.expression);
                callArguments(node.arguments ?? []);
                return;
            }
            const declaration = checker.getResolvedSignature(node)?.getDeclaration();
            if (!collection && declaration && !declaration.getSourceFile().isDeclarationFile
                && checker.getSignaturesOfType(checker.getTypeAtLocation(node.expression), ts.SignatureKind.Construct).length) {
                emit("call", 1 + (node.arguments?.length ?? 0));
                emit("global", "constructClass");
                expression(node.expression);
                callArguments(node.arguments ?? []);
                return;
            }
            unsupported(node, "Construction requires a declared class or an empty native collection");
        }
        if (ts.isArrayLiteralExpression(node)) {
            const snapshot = collectionSnapshot(node);
            if (snapshot) {
                const element = checker.getIndexTypeOfType(checker.getTypeAtLocation(node), ts.IndexKind.Number);
                if (!element) unsupported(node, "A collection snapshot requires a known element type");
                denseType(node, element);
                emit("collection-snapshot", snapshot.field);
                return expression(snapshot.source);
            }
            if (node.elements.length === 1 && ts.isSpreadElement(node.elements[0])) {
                const source = node.elements[0].expression;
                if (ts.isArrayLiteralExpression(source) && source.elements.every(item => !ts.isOmittedExpression(item)
                    && !ts.isSpreadElement(item) && knownPresent(checker.getTypeAtLocation(item)))) return expression(source);
                if (nativeMultiCall(source)) {
                    emit("multi-array");
                    return call(source, "multi");
                }
                if (nativeArrayReference(source) || knownTuple(checker.getTypeAtLocation(source))) {
                    emit("array-copy");
                    return expression(source);
                }
            }
            const contextual = checker.getContextualType(node);
            const tuple = knownTuple(checker.getTypeAtLocation(node)) || contextual && knownTuple(contextual);
            const luaSlots = tuple || luaArrayAbiReference(node);
            emit("array", node.elements.length);
            for (const element of node.elements) {
                if (ts.isSpreadElement(element)) {
                    const source = element.expression;
                    const collection = spreadCollection(source);
                    if (collection) {
                        emit("spread-array");
                        emit("collection-snapshot", collection.field);
                        expression(collection.source);
                        continue;
                    }
                    if (denseMultiCall(source)) {
                        emit("spread-array");
                        emit("multi-array");
                        call(source, "multi");
                        continue;
                    }
                    const type = checker.getTypeAtLocation(source);
                    const item = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
                    const luaSequence = luaArrayAbiReference(source);
                    if (!item || !(denseArrayReference(source) || knownTuple(type) || luaSequence)) unsupported(element, "Array spread requires a proven sequence");
                    if (!luaSequence) denseType(element, item);
                    emit("spread-array");
                    expression(source);
                    continue;
                }
                if (!luaSlots) denseValue(element);
                if (luaSlots && ts.isOmittedExpression(element)) emit("literal", "nil");
                else expression(element);
            }
            return;
        }
        if (ts.isObjectLiteralExpression(node)) {
            const properties = objectFields(node);
            emit("object", properties.length);
            for (const property of properties) {
                if (property.spreadSource) {
                    emit("field", text(property.key));
                    emit("property", text(property.key));
                    expression(property.spreadSource);
                    continue;
                }
                if (ts.isShorthandPropertyAssignment(property) && !property.objectAssignmentInitializer) {
                    emit("field", text(property.name.text));
                    reference(checker.getShorthandAssignmentValueSymbol(property), property.name);
                } else if (ts.isPropertyAssignment(property)) {
                    if (ts.isNumericLiteral(property.name) || ts.isComputedPropertyName(property.name)) {
                        const key = ts.isNumericLiteral(property.name) ? property.name : property.name.expression;
                        if (!ts.isNumericLiteral(key) && !recordKey(checker.getTypeAtLocation(key))) {
                            unsupported(property.name, "Computed record fields require string or numeric keys");
                        }
                        emit("computed-field");
                        expression(key);
                    } else emit("field", text(propertyName(property.name)));
                    expression(property.initializer);
                } else if (ts.isSpreadAssignment(property)) {
                    emit("spread-fields", nativeSpread(property.expression));
                    expression(property.expression);
                } else if (ts.isMethodDeclaration(property)) objectMethod(property);
                else unsupported(property);
            }
            return;
        }
        if (ts.isFunctionExpression(node) && !node.asteriskToken && !node.modifiers?.length) {
            const usesSelf = functionHasSelf(node);
            const opcode = usesSelf ? "object-method" : "arrow";
            const params = parameters(node.parameters, usesSelf);
            const symbol = node.name && checker.getSymbolAtLocation(node.name);
            if (symbol && (referencesBinding(node.body, symbol) || node.parameters.some(param => referencesBinding(param, symbol)))) {
                emit(`named-${opcode}`, binding(symbol, node.name), ...params);
            } else emit(opcode, ...params);
            return body(node.body, node.parameters);
        }
        if (ts.isArrowFunction(node) && !node.modifiers?.length) {
            emit(arrowReceivesSelf(node) ? "arrow-receiver" : "arrow", ...parameters(node.parameters));
            if (ts.isBlock(node.body)) body(node.body, node.parameters);
            else {
                const prelude = parameterPrelude(node.parameters);
                emit("block", 1 + prelude.length);
                for (const step of prelude) step();
                returnValue(node.body, node);
            }
            return;
        }
        if (ts.isTypeOfExpression(node)) {
            emit("type-of");
            return expression(node.expression);
        }
        if (ts.isConditionalExpression(node)) {
            emit(luaAlwaysTruthy(checker.getTypeAtLocation(node.whenTrue)) ? "select-truthy"
                : luaAlwaysTruthy(checker.getTypeAtLocation(node.whenFalse)) ? "select-else-truthy" : "select");
            booleanCondition(node.condition);
            expression(node.whenTrue);
            expression(node.whenFalse);
            return;
        }
        if (ts.isBinaryExpression(node)) {
            const op = node.operatorToken.kind;
            if (op === K.InstanceOfKeyword) {
                if (!nativeClass(node.right)) unsupported(node.right, "Instance tests require a declared native class");
                emit("instance-of");
                expression(node.left);
                return expression(node.right);
            }
            if (op === K.InKeyword) {
                if (!recordKey(checker.getTypeAtLocation(node.left)) || !tableType(checker.getTypeAtLocation(node.right))
                    || nativeArrayReference(node.right) || collectionReference(node.right)) {
                    unsupported(node, "Membership tests require a string or number key and a record");
                }
                if (ts.isStringLiteral(node.left)) {
                    emit("has-property", text(node.left.text));
                    return expression(node.right);
                }
                emit("call", 2);
                emit("global", "tableHas");
                expression(node.left);
                return expression(node.right);
            }
            if (op === K.EqualsToken) {
                emit("assignment");
                assignable(node.left);
                return expression(node.right);
            }
            if (op === K.QuestionQuestionEqualsToken) {
                emit("nullish-assignment");
                assignable(node.left);
                return expression(node.right);
            }
            if (op === K.BarBarEqualsToken || op === K.AmpersandAmpersandEqualsToken) {
                if (!addonSource(node) && !luaTruthValue(checker.getTypeAtLocation(node.left))) {
                    unsupported(node.left, "Logical assignment requires a Lua-compatible condition");
                }
                emit("logical-assignment", op === K.BarBarEqualsToken ? "or" : "and");
                assignable(node.left);
                return expression(node.right);
            }
            if (compoundOperators.has(op)) return compoundAssignment(node);
            if (op === K.EqualsEqualsToken || op === K.ExclamationEqualsToken) {
                if (node.left.kind !== K.NullKeyword && node.right.kind !== K.NullKeyword) {
                    unsupported(node, "Loose equality is only supported for testing null or undefined together");
                }
                const value = node.right.kind === K.NullKeyword ? node.left : node.right;
                emit("binary", op === K.EqualsEqualsToken ? "==" : "~=");
                if (value.kind === K.NullKeyword) emit("literal", "nil");
                else expression(value);
                return emit("literal", "nil");
            }
            if (op === K.QuestionQuestionToken) {
                emit(luaNullishOr(checker.getTypeAtLocation(node.left)) ? "nullish-or" : "nullish");
                expression(node.left);
                return expression(node.right);
            }
            if (op === K.AmpersandAmpersandToken || op === K.BarBarToken) {
                emit("binary", op === K.AmpersandAmpersandToken ? "and" : "or");
                booleanCondition(node.left);
                return expression(node.right);
            }
            if (op === K.EqualsEqualsEqualsToken || op === K.ExclamationEqualsEqualsToken) {
                const comparison = op === K.EqualsEqualsEqualsToken ? "==" : "~=";
                const typeOf = ts.isTypeOfExpression(node.left) ? node.left : node.right;
                const name = typeOf === node.left ? node.right : node.left;
                if (ts.isTypeOfExpression(typeOf) && ts.isStringLiteralLike(name)) {
                    const operand = typeOf.expression;
                    if (["boolean", "number", "string", "undefined"].includes(name.text)) {
                        emit("primitive-type-test", comparison, name.text === "undefined" ? "nil" : name.text);
                        return expression(operand);
                    }
                    // Structural annotations can also describe the static members of a compiled class table.
                    if (name.text === "object" && (luaValueFacts(operand) & luaValueIsNotClass)) {
                        emit("primitive-type-test", comparison, "table");
                        return expression(operand);
                    }
                }
                emit("binary", comparison);
            } else if ([K.MinusToken, K.AsteriskToken, K.AsteriskAsteriskToken, K.SlashToken, K.PercentToken, K.LessThanToken,
                K.LessThanEqualsToken, K.GreaterThanToken, K.GreaterThanEqualsToken].includes(op)) {
                const comparison = [K.LessThanToken, K.LessThanEqualsToken, K.GreaterThanToken, K.GreaterThanEqualsToken].includes(op);
                if (!comparison || !knownString(checker.getTypeAtLocation(node.left)) || !knownString(checker.getTypeAtLocation(node.right))) {
                    numberOperand(node.left, "Numeric operator requires a number on the left");
                    numberOperand(node.right, "Numeric operator requires a number on the right");
                }
                if (op === K.PercentToken && addon) emit("lua-modulo");
                else emit("binary", op === K.AsteriskAsteriskToken ? "^" : node.operatorToken.getText());
            } else if (op === K.PlusToken) {
                const left = checker.getTypeAtLocation(node.left);
                const right = checker.getTypeAtLocation(node.right);
                if (knownNumber(left) && knownNumber(right)) emit("binary", "+");
                else if (knownString(left) && stringOrNumber(right)
                    || stringOrNumber(left) && knownString(right)) emit("binary", "..");
                else if (addonSource(node) && (knownString(left) || knownString(right))) {
                    emit("binary", "..");
                    if (!stringOrNumber(left)) { emit("call", 1); emit("global", "tostring"); }
                    expression(node.left);
                    if (!stringOrNumber(right)) { emit("call", 1); emit("global", "tostring"); }
                    return expression(node.right);
                }
                else unsupported(node, "Plus requires numeric addition or known string concatenation");
            } else unsupported(node.operatorToken);
            expression(node.left);
            expression(node.right);
            return;
        }
        if (ts.isPrefixUnaryExpression(node) && node.operator === K.ExclamationToken) {
            emit("not");
            return booleanCondition(node.operand);
        }
        if (ts.isPrefixUnaryExpression(node) && node.operator === K.MinusToken) {
            numberOperand(node.operand, "Negation requires a known number");
            emit("negate");
            return expression(node.operand);
        }
        if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node))
            && (node.operator === K.PlusPlusToken || node.operator === K.MinusMinusToken)) return update(node);
        unsupported(node);
    }

    return expression;
}
