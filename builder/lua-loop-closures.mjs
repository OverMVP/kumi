import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const framework = fileURLToPath(new URL("../", import.meta.url));
const resultFile = resolve(framework, "src/result.ts");
const protectFile = resolve(framework, "wow/protect.ts");
const arrayCallbacks = new Set([
    "every", "filter", "find", "findIndex", "findLast", "findLastIndex", "flatMap", "forEach", "map",
    "reduce", "reduceRight", "some", "sort", "toSorted",
]);

export function lintLuaLoopClosures(ts, source, checker, report) {
    const bindings = new Map();

    function collectLoops(node) {
        if (ts.isForStatement(node) && node.initializer && ts.isVariableDeclarationList(node.initializer)
            && (node.initializer.flags & ts.NodeFlags.Let)) {
            function addBinding(name) {
                if (ts.isIdentifier(name)) {
                    const symbol = checker.getSymbolAtLocation(name);
                    if (symbol) bindings.set(symbol, node);
                } else {
                    for (const element of name.elements) {
                        if (ts.isBindingElement(element)) addBinding(element.name);
                    }
                }
            }
            for (const declaration of node.initializer.declarations) addBinding(declaration.name);
        }
        ts.forEachChild(node, collectLoops);
    }

    collectLoops(source);
    if (!bindings.size) return;

    const references = new Map();
    function collectReferences(node) {
        if (ts.isTypeNode(node)) return;
        if (ts.isIdentifier(node)) {
            const parent = node.parent;
            const symbol = ts.isShorthandPropertyAssignment(parent) && parent.name === node
                ? checker.getShorthandAssignmentValueSymbol(parent)
                : checker.getSymbolAtLocation(node);
            if (symbol && !symbol.declarations?.some(declaration => declaration.name === node)) {
                if (!references.has(symbol)) references.set(symbol, []);
                references.get(symbol).push(node);
            }
        }
        ts.forEachChild(node, collectReferences);
    }

    collectReferences(source);
    const proofs = new Map();

    function atCall(node, boundary) {
        const expression = outside(node);
        const call = expression.parent;
        if (!ts.isCallExpression(call)) return false;
        const index = call.arguments.indexOf(expression);
        return (call.expression === expression || (index !== -1 && synchronousParameter(call, index)))
            && synchronousWithin(call, boundary);
    }

    function synchronousParameter(call, index) {
        if (index === 0 && isSynchronousApi(ts, checker.getResolvedSignature(call)?.declaration)) return true;
        const target = ts.skipOuterExpressions(call.expression);
        const declaration = ts.isIdentifier(target) ? checker.getSymbolAtLocation(target)?.valueDeclaration : undefined;
        const fn = declaration && ts.isFunctionDeclaration(declaration) ? declaration
            : declaration && ts.isVariableDeclaration(declaration) && isConst(declaration)
                ? declaration.initializer && ts.skipOuterExpressions(declaration.initializer)
                : target;
        if (!fn || fn.getSourceFile() !== source || !isSynchronousSyntax(ts, fn)) return false;
        const receiver = fn.parameters[0]?.name;
        const offset = receiver && ts.isIdentifier(receiver) && receiver.text === "this" ? 1 : 0;
        const parameter = fn.parameters[index + offset];
        if (!parameter || parameter.dotDotDotToken || !ts.isIdentifier(parameter.name)) return false;
        if (call.arguments.slice(0, index).some(ts.isSpreadElement)) return false;
        return prove(parameter, fn, () => usesOf(parameter.name).every(use => atCall(use, fn)));
    }

    function synchronousWithin(node, boundary) {
        for (let current = node.parent; current; current = current.parent) {
            if (current === boundary) return true;
            if (ts.isFunctionLike(current)) {
                return prove(current, boundary, () => synchronousFunction(current, boundary));
            }
        }
        return false;
    }

    function synchronousFunction(fn, boundary) {
        if (!isSynchronousSyntax(ts, fn)) return false;
        if (ts.isFunctionDeclaration(fn)) {
            return !!fn.name && usesOf(fn.name).every(use => atCall(use, boundary));
        }
        if (ts.isFunctionExpression(fn) && fn.name && usesOf(fn.name).length) return false;
        const expression = outside(fn);
        const declaration = expression.parent;
        if (ts.isVariableDeclaration(declaration) && declaration.initializer === expression && isConst(declaration)) {
            return ts.isIdentifier(declaration.name) && usesOf(declaration.name).every(use => atCall(use, boundary));
        }
        return atCall(expression, boundary);
    }

    function usesOf(name) {
        return references.get(checker.getSymbolAtLocation(name)) ?? [];
    }

    function prove(node, boundary, check) {
        if (!proofs.has(boundary)) proofs.set(boundary, new Map());
        const status = proofs.get(boundary);
        if (status.has(node)) return status.get(node);
        // Treat cycles as unknown instead of assuming a recursive call stays synchronous.
        status.set(node, false);
        const proven = check();
        status.set(node, proven);
        return proven;
    }

    function isConst(declaration) {
        return ts.isVariableDeclarationList(declaration.parent) && (declaration.parent.flags & ts.NodeFlags.Const) !== 0;
    }

    function outside(node) {
        while (node.parent && ts.isOuterExpression(node.parent) && node.parent.expression === node) node = node.parent;
        return node;
    }

    for (const [symbol, loop] of bindings) {
        const uses = references.get(symbol) ?? [];
        if (!uses.some(use => isWrite(ts, use))) continue;
        for (const use of uses) {
            if (!synchronousWithin(use, loop)) {
                report(use, "Lua 5.1 reuses the '"
                    + use.text + "' binding across iterations. Capture a const declared inside the loop.");
            }
        }
    }
}

function isSynchronousSyntax(ts, fn) {
    return (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn))
        && !!fn.body && !fn.asteriskToken && !fn.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword);
}

function isSynchronousApi(ts, signature) {
    if (!signature) return false;
    const source = signature.getSourceFile();
    const file = resolve(source.fileName);
    if (file === resultFile || file === protectFile) {
        const owner = signature.parent;
        return (file === resultFile && ts.isFunctionTypeNode(signature) && ts.isTypeAliasDeclaration(owner)
            && owner.name.text === "Protect")
            || (ts.isFunctionDeclaration(signature) && (file === resultFile ? signature.name?.text === "direct"
                : signature.name?.text === "protect" || signature.name?.text === "pcall"));
    }
    const owner = signature.parent;
    return source.isDeclarationFile && dirname(file) === dirname(resolve(ts.getDefaultLibFilePath({})))
        && /^lib\..+\.d\.ts$/.test(basename(file))
        && ts.isMethodSignature(signature) && ts.isIdentifier(signature.name) && arrayCallbacks.has(signature.name.text)
        && ts.isInterfaceDeclaration(owner) && (owner.name.text === "Array" || owner.name.text === "ReadonlyArray");
}

function isWrite(ts, node) {
    // Object and array assignment patterns use the expression nodes until they reach the assignment.
    for (let parent = node.parent; parent; node = parent, parent = parent.parent) {
        if (ts.isBinaryExpression(parent)) {
            return parent.left === node && parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
                && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
        }
        if (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) {
            return parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken;
        }
        if (ts.isForOfStatement(parent) || ts.isForInStatement(parent)) return parent.initializer === node;
        if ((ts.isOuterExpression(parent) && parent.expression === node)
            || ts.isArrayLiteralExpression(parent) || ts.isObjectLiteralExpression(parent)
            || ts.isSpreadElement(parent) || ts.isSpreadAssignment(parent)
            || (ts.isPropertyAssignment(parent) && parent.initializer === node)
            || (ts.isShorthandPropertyAssignment(parent) && parent.name === node)) continue;
        return false;
    }
    return false;
}
