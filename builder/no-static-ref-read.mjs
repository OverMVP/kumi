import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getReactiveMap } from "./jsx-lists.mjs";

const reactivity = fileURLToPath(new URL("../src/reactivity.ts", import.meta.url));
const reactiveScope = fileURLToPath(new URL("../src/reactive-scope.ts", import.meta.url));
const keyedList = fileURLToPath(new URL("../src/keyed-list.ts", import.meta.url));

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

function isCanonicalValue(ts, checker, node) {
    const index = ts.isElementAccessExpression(node) ? node.argumentExpression : undefined;
    const name = ts.isPropertyAccessExpression(node) ? node.name.text
        : index && ts.isStringLiteralLike(index) ? index.text : undefined;
    if (name !== "value") return false;

    const target = outerExpression(ts, node);
    const parent = target.parent;
    if (ts.isBinaryExpression(parent) && parent.left === target && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) return false;

    const type = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
    const types = type.isUnion() ? type.types : [type];
    return types.every(member => {
        const property = checker.getPropertyOfType(checker.getApparentType(member), "value");
        const declarations = property?.declarations;
        return declarations?.length && declarations.every(declaration => ts.isPropertySignature(declaration)
            && ts.isInterfaceDeclaration(declaration.parent) && ["Ref", "ReadonlyRef"].includes(declaration.parent.name.text)
            && sameFile(ts, declaration, reactivity));
    });
}

function tracksArgument(ts, checker, call, index) {
    const declaration = checker.getResolvedSignature(call)?.declaration;
    if (!declaration || !ts.isFunctionDeclaration(declaration) || !declaration.name) return false;
    const name = declaration.name.text;
    if (name === "jsxMap" || name === "jsxList") {
        return index < (name === "jsxMap" ? 3 : 1) && sameFile(ts, declaration, keyedList);
    }
    return index === 0 && ["computed", "computedResult", "watch", "watchEffect"].includes(name)
        && (sameFile(ts, declaration, reactivity) || sameFile(ts, declaration, reactiveScope));
}

/** Report eager reads of the canonical Kumi ref property in original TSX. */
export function lintNoStaticRefRead(ts, source, checker, report) {
    if (source.isDeclarationFile || !source.fileName.endsWith(".tsx")) return;
    const directMaps = new Set();

    function visit(node, eager, tracked) {
        if (ts.isTypeNode(node)) return;
        if (ts.isFunctionLike(node)) {
            const expression = outerExpression(ts, node);
            const call = expression.parent;
            const invoked = call && ts.isCallExpression(call);
            if (!invoked || call.expression !== expression) {
                const argument = invoked ? call.arguments.indexOf(expression) : -1;
                const callbackTracked = argument >= 0
                    && ((argument === 0 && directMaps.has(call)) || tracksArgument(ts, checker, call, argument));
                // A computed method name runs while its surrounding object is built.
                ts.forEachChild(node, child => child === node.name
                    ? visit(child, eager, tracked) : visit(child, false, callbackTracked));
                return;
            }
        }

        eager ||= ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node);
        const mapping = getReactiveMap(ts, node);
        if (mapping) {
            directMaps.add(mapping.call);
            visit(node.expression, eager, true);
            return;
        }

        if (eager && !tracked && isCanonicalValue(ts, checker, node)) {
            report(node, "JSX snapshots this Kumi ref. Pass the ref to a reactive prop or text child, or derive the value in computed().");
        }
        ts.forEachChild(node, child => visit(child, eager, tracked));
    }

    visit(source, false, false);
}
