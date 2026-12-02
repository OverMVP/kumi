import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getReactiveMap } from "./jsx-lists.mjs";

const reactivity = fileURLToPath(new URL("../src/reactivity.ts", import.meta.url));
const reactiveScope = fileURLToPath(new URL("../src/reactive-scope.ts", import.meta.url));
const keyedList = fileURLToPath(new URL("../src/keyed-list.ts", import.meta.url));
const setupStore = fileURLToPath(new URL("../state/setup-store.ts", import.meta.url));

function sameFile(ts, node, path) {
    const source = resolve(node.getSourceFile().fileName);
    return ts.sys.useCaseSensitiveFileNames ? source === path : source.toLowerCase() === path.toLowerCase();
}

function outerExpression(ts, node) {
    let expression = node;
    for (let parent = node.parent; parent && parent.expression === expression; parent = parent.parent) {
        if (!ts.isParenthesizedExpression(parent) && !ts.isAsExpression(parent) && !ts.isTypeAssertionExpression(parent)
            && !ts.isNonNullExpression(parent) && !ts.isSatisfiesExpression(parent)) break;
        expression = parent;
    }
    return expression;
}

function readName(ts, node) {
    const index = ts.isElementAccessExpression(node) ? node.argumentExpression : undefined;
    const name = ts.isPropertyAccessExpression(node) ? node.name.text
        : index && ts.isStringLiteralLike(index) ? index.text : undefined;
    if (name === undefined) return;
    const target = outerExpression(ts, node);
    const parent = target.parent;
    if (ts.isBinaryExpression(parent) && parent.left === target && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) return;
    return name;
}

function isCanonicalValue(ts, checker, member) {
    const property = checker.getPropertyOfType(checker.getApparentType(member), "value");
    const declarations = property?.declarations;
    return declarations?.length && declarations.every(declaration => ts.isPropertySignature(declaration)
        && ts.isInterfaceDeclaration(declaration.parent) && ["Ref", "ReadonlyRef"].includes(declaration.parent.name.text)
        && sameFile(ts, declaration, reactivity));
}

function isMarker(ts, declaration, name, file) {
    return ts.isPropertySignature(declaration) && ts.isComputedPropertyName(declaration.name)
        && ts.isIdentifier(declaration.name.expression) && declaration.name.expression.text === name && sameFile(ts, declaration, file);
}

function isStoreRef(ts, type) {
    return type.getProperties().some(property => property.declarations?.some(declaration =>
        isMarker(ts, declaration, "signalSource", reactivity) || isMarker(ts, declaration, "computedSource", reactivity)
        || isMarker(ts, declaration, "readonlySource", setupStore)));
}

function argumentContext(ts, checker, call, index) {
    const declaration = checker.getResolvedSignature(call)?.declaration;
    // Scope methods are declared on the ReactiveScope interface; the free functions are declarations.
    if (!declaration || !(ts.isFunctionDeclaration(declaration) || ts.isMethodSignature(declaration))
        || !declaration.name || !ts.isIdentifier(declaration.name)) return;
    const name = declaration.name.text;
    if ((name === "jsxMap" || name === "jsxList") && sameFile(ts, declaration, keyedList)) {
        if (name === "jsxMap" && index === 2) return "row";
        if (index < (name === "jsxMap" ? 2 : 1)) return "binding";
    }
    if (index === 0 && ["computed", "computedResult", "watch", "watchEffect", "bindEffect", "derived"].includes(name)
        && (sameFile(ts, declaration, reactivity) || sameFile(ts, declaration, reactiveScope))) return "binding";
}

const snapshotMessage = "JSX snapshots this Kumi ref. Pass the ref to a reactive prop or text child, or derive the value in computed().";
const rowMessage = "This read makes the keyed row reactive as a whole. Pass a binding to the affected prop or move the read into computed().";
const keyMessage = "This reactive value is used to construct JSX identity. Keep the key stable and bind the changing value to the control instead.";

/** Check original project TSX and the setup of components reached from reactive rows. */
export function lintReactiveJsx(ts, sources, checker, report) {
    const project = new Set(sources);
    const directMaps = new Set();
    const components = new Set();
    const reported = new Set();
    const selectorReads = new Map();
    const storeFields = new WeakMap();

    function storeField(type, name, node) {
        let fields = storeFields.get(type);
        if (!fields) {
            fields = new Map();
            storeFields.set(type, fields);
        }
        if (fields.has(name)) return fields.get(name);
        const shape = type.getProperties().find(property => property.declarations?.some(declaration =>
            isMarker(ts, declaration, "setupStoreShape", setupStore)));
        const field = shape && checker.getPropertyOfType(checker.getTypeOfSymbolAtLocation(shape, node), name);
        const reactive = !!field && isStoreRef(ts, checker.getTypeOfSymbolAtLocation(field, node));
        fields.set(name, reactive);
        return reactive;
    }

    function readsField(receiver, name, includeStore) {
        if (name === undefined || name !== "value" && !includeStore) return false;
        const type = checker.getNonNullableType(checker.getTypeAtLocation(receiver));
        const types = type.isUnion() ? type.types : [type];
        return types.every(member => name === "value" && isCanonicalValue(ts, checker, member)
            || includeStore && storeField(member, name, receiver));
    }

    function readsReactiveProperty(node, includeStore) {
        const name = readName(ts, node);
        return name !== undefined && readsField(node.expression, name, includeStore);
    }

    function readsSelector(node) {
        if (!ts.isCallExpression(node) || node.arguments.length !== 0) return false;
        const declaration = checker.getResolvedSignature(node)?.declaration;
        if (!declaration?.body || !project.has(declaration.getSourceFile())) return false;
        if (selectorReads.has(declaration)) return selectorReads.get(declaration);

        // Inspect one synchronous selector body. Callbacks and further calls have their own scope.
        function readsInBody(child) {
            if (ts.isFunctionLike(child) || ts.isTypeNode(child)) return false;
            return readsReactiveProperty(child, true) || ts.forEachChild(child, readsInBody) === true;
        }
        const reactive = readsInBody(declaration.body);
        selectorReads.set(declaration, reactive);
        return reactive;
    }

    function collectComponent(tag) {
        const symbol = checker.getSymbolAtLocation(tag);
        const target = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
        const declaration = target?.valueDeclaration;
        if (!declaration || !project.has(declaration.getSourceFile())) return;
        const implementation = ts.isVariableDeclaration(declaration) ? declaration.initializer && outerExpression(ts, declaration.initializer)
            : declaration;
        if (implementation && ts.isFunctionLike(implementation) && implementation.body) components.add(implementation.body);
    }

    function warn(node, message) {
        if (reported.has(node)) return;
        reported.add(node);
        report(node, message);
    }

    function mapsText(call) {
        const element = checker.getIndexTypeOfType(checker.getTypeAtLocation(call), ts.IndexKind.Number);
        const scalars = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike
            | ts.TypeFlags.Null | ts.TypeFlags.Undefined;
        return element && (element.isUnion() ? element.types : [element]).every(type => (type.flags & scalars) !== 0);
    }

    function visit(node, eager, tracked, row = false, identity = false) {
        if (ts.isTypeNode(node)) return;
        if (ts.isFunctionLike(node)) {
            const expression = outerExpression(ts, node);
            const call = expression.parent;
            const invoked = call && ts.isCallExpression(call);
            if (!invoked || call.expression !== expression) {
                const argument = invoked ? call.arguments.indexOf(expression) : -1;
                const context = argument >= 0 && (argument === 0 && directMaps.has(call) ? "row" : argumentContext(ts, checker, call, argument));
                // A computed method name runs while its surrounding object is built.
                ts.forEachChild(node, child => child === node.name
                    ? visit(child, eager, tracked, row, identity) : visit(child, false, context === "binding", context === "row"));
                return;
            }
        }

        eager ||= ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node);
        const mapping = getReactiveMap(ts, node);
        if (mapping && !mapsText(mapping.call)) {
            directMaps.add(mapping.call);
            visit(node.expression, eager, true);
            return;
        }
        if (row && (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))) collectComponent(node.tagName);
        identity ||= ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.name.text === "key";
        if (!tracked && (eager || row) && (readsReactiveProperty(node, row || identity) || (row || identity) && readsSelector(node))) {
            warn(node, identity ? keyMessage : row ? rowMessage : snapshotMessage);
        }
        if (row && ts.isVariableDeclaration(node) && node.initializer && ts.isObjectBindingPattern(node.name)) {
            for (const binding of node.name.elements) {
                const field = binding.propertyName ?? binding.name;
                if (!binding.dotDotDotToken && (ts.isIdentifier(field) || ts.isStringLiteralLike(field))
                    && readsField(node.initializer, field.text, true)) warn(field, rowMessage);
            }
        }
        if (!tracked && eager && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
            && node.expression.name.text === "map" && ts.isArrayLiteralExpression(node.expression.expression)) {
            visit(node.expression.expression, true, false, row, true);
            for (const argument of node.arguments) visit(argument, eager, tracked, row, identity);
            return;
        }
        ts.forEachChild(node, child => visit(child, eager, tracked, row, identity));
    }

    for (const source of sources) if (!source.isDeclarationFile && source.fileName.endsWith(".tsx")) visit(source, false, false);
    for (const body of components) visit(body, false, false, true);
}
