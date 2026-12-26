import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const reactivity = fileURLToPath(new URL("../src/reactivity.ts", import.meta.url));
const elements = fileURLToPath(new URL("../src/elements.ts", import.meta.url));

function sameFile(ts, declaration, path) {
    const source = resolve(declaration.getSourceFile().fileName);
    const canonical = ts.createGetCanonicalFileName(ts.sys.useCaseSensitiveFileNames);
    return canonical(source) === canonical(path) || canonical(ts.sys.realpath(source)) === canonical(path);
}

export function isCanonicalValue(ts, checker, type) {
    const property = checker.getPropertyOfType(checker.getApparentType(type), "value");
    const declarations = property?.declarations;
    return declarations?.length && declarations.every(declaration => ts.isPropertySignature(declaration)
        && ts.isInterfaceDeclaration(declaration.parent) && ["Ref", "ReadonlyRef"].includes(declaration.parent.name.text)
        && sameFile(ts, declaration, reactivity));
}

const setupStore = fileURLToPath(new URL("../state/setup-store.ts", import.meta.url));

function isMarker(ts, declaration, name, file) {
    return ts.isPropertySignature(declaration) && ts.isComputedPropertyName(declaration.name)
        && ts.isIdentifier(declaration.name.expression) && declaration.name.expression.text === name && sameFile(ts, declaration, file);
}

export function isStoreSignal(ts, type) {
    return type.getProperties().some(property => property.declarations?.some(declaration =>
        isMarker(ts, declaration, "signalSource", reactivity)));
}

function isStoreRef(ts, type) {
    return type.getProperties().some(property => property.declarations?.some(declaration =>
        isMarker(ts, declaration, "signalSource", reactivity) || isMarker(ts, declaration, "computedSource", reactivity)
        || isMarker(ts, declaration, "readonlySource", setupStore)));
}

// The setup shape is also the source of truth for static write checks.
export function storeSource(ts, checker, type, node) {
    const shape = type.getProperties().find(property => property.declarations?.some(declaration =>
        isMarker(ts, declaration, "setupStoreShape", setupStore)));
    return shape && checker.getTypeOfSymbolAtLocation(shape, node);
}

const storeFields = new WeakMap();

export function isStoreField(ts, checker, type, name, node) {
    let fields = storeFields.get(type);
    if (!fields) {
        fields = new Map();
        storeFields.set(type, fields);
    }
    if (fields.has(name)) return fields.get(name);
    const source = storeSource(ts, checker, type, node);
    const field = source && checker.getPropertyOfType(source, name);
    const reactive = !!field && isStoreRef(ts, checker.getTypeOfSymbolAtLocation(field, node));
    fields.set(name, reactive);
    return reactive;
}

function kumiFactory(ts, checker, node, options) {
    const file = node.getSourceFile();
    function pragma(key, field) {
        const value = file.pragmas.get(key);
        return (Array.isArray(value) ? value[0] : value)?.arguments[field];
    }
    const runtime = pragma("jsxruntime", "runtime");
    if (options.jsx === ts.JsxEmit.ReactJSX) return runtime !== "classic"
        && (pragma("jsximportsource", "factory") ?? options.jsxImportSource) === "@kumi/core";
    if (options.jsx !== ts.JsxEmit.React || runtime === "automatic") return false;
    const factory = pragma("jsx", "factory") ?? options.jsxFactory;
    if (!factory || factory.includes(".")) return false;
    const local = checker.resolveName(factory, node, ts.SymbolFlags.Value, false);
    const target = local?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(local) : undefined;
    return target?.name === "createElement" && target.valueDeclaration && sameFile(ts, target.valueDeclaration, elements);
}

export function stableName(ts, checker, node) {
    const symbol = checker.getSymbolAtLocation(node);
    let source = symbol?.valueDeclaration;
    while (source && ts.isBindingElement(source)) source = source.parent.parent;
    if (!source) return false;
    if (ts.isVariableDeclaration(source)) return (source.parent.flags & ts.NodeFlags.Const) !== 0;
    if (!ts.isParameter(source)) return false;
    function written(child) {
        if (ts.isIdentifier(child) && child.text === node.text && ts.isAssignmentTarget(child)
            && checker.getSymbolAtLocation(child) === symbol) return true;
        return ts.forEachChild(child, written);
    }
    return !written(source.parent);
}

/** Shared by the compiler and diagnostics. Only defer scalar, side-effect-free reads
 * accepted by an actual binding. Never use a structural match on { value: T }. */
export function automaticBinding(ts, checker, attr, options = {}, read) {
    const expression = read ?? (attr.initializer && ts.isJsxExpression(attr.initializer) && attr.initializer.expression);
    if (!expression || !ts.isIdentifier(attr.name) || !["opacity", "shown", "width", "height", "nativeScale",
        "fontSize", "value", "color", "src", "nativeDesaturated", "maskPath", "disabled", "checked", "min", "max"].includes(attr.name.text)
        || !expression.getText().includes(".") || !kumiFactory(ts, checker, attr, options)) return;
    if (attr.parent.properties.some(ts.isJsxSpreadAttribute)) return;
    const K = ts.SyntaxKind, T = ts.TypeFlags;
    const scalar = T.BooleanLike | T.NumberLike | T.StringLike;
    const every = (type, accept) => type.isUnion() ? type.types.every(accept) : accept(type);
    const result = checker.getTypeAtLocation(expression);
    if (!every(result, part => part.flags & scalar)) return;
    const expected = checker.getContextualType(read ? attr.initializer.expression : expression);
    if (!expected?.isUnion() || !expected.types.some(part => part.getSymbol()?.name === "ReadonlyRef"
        && isCanonicalValue(ts, checker, part) && checker.isTypeAssignableTo(result,
            checker.getTypeOfSymbolAtLocation(part.getProperty("value"), expression)))) return;
    let reads = 0;
    function pure(node) {
        if (ts.isParenthesizedExpression(node)) return pure(node.expression);
        if (ts.isConditionalExpression(node)) return pure(node.condition) && pure(node.whenTrue) && pure(node.whenFalse);
        if (ts.isBinaryExpression(node)) return [K.AmpersandAmpersandToken, K.BarBarToken, K.QuestionQuestionToken,
            K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.LessThanToken, K.LessThanEqualsToken,
            K.GreaterThanToken, K.GreaterThanEqualsToken, K.PlusToken, K.MinusToken, K.AsteriskToken,
            K.SlashToken, K.PercentToken].includes(node.operatorToken.kind) && pure(node.left) && pure(node.right);
        if (ts.isPrefixUnaryExpression(node)) return [K.ExclamationToken, K.MinusToken, K.PlusToken].includes(node.operator)
            && pure(node.operand);
        if (ts.isIdentifier(node)) return node.text === "undefined"
            || stableName(ts, checker, node) && every(checker.getTypeAtLocation(node), part => part.flags & scalar);
        if (ts.isPropertyAccessExpression(node) && !node.questionDotToken
            && ts.isIdentifier(node.expression) && stableName(ts, checker, node.expression)
            && every(checker.getTypeAtLocation(node.expression), part =>
                node.name.text === "value" && isCanonicalValue(ts, checker, part)
                || isStoreField(ts, checker, part, node.name.text, node.expression))
            && every(checker.getTypeAtLocation(node), part => part.flags & (scalar | T.Undefined | T.Null))) {
            reads++;
            return true;
        }
        return ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)
            || [K.TrueKeyword, K.FalseKeyword, K.NullKeyword].includes(node.kind);
    }
    if (!pure(expression) || !reads) return;
    if (ts.isPropertyAccessExpression(expression) && expression.name.text === "value"
        && every(checker.getTypeAtLocation(expression.expression), part => isCanonicalValue(ts, checker, part))
        && checker.isTypeAssignableTo(checker.getTypeAtLocation(expression.expression), expected)) return "ref";
    return "derived";
}
