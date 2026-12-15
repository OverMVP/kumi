import { automaticBinding } from "./jsx-bindings.mjs";

// Inline `computed(() => value)` in a JSX attribute becomes `derived(() => value)` when the attribute also takes the
// plain value, which marks it as a binding. A binding reads its value once per update, so the computed's node,
// versions and Result only cost memory. A computed kept in a variable stays shared and is left alone.

function unwrap(ts, expression) {
    while (expression && ts.isParenthesizedExpression(expression)) expression = expression.expression;
    return expression;
}

export function transformJsxGetters(ts, path, source, { program, isComputedSymbol }) {
    if (!path.endsWith(".tsx")) return undefined;
    const file = program.getSourceFile(path);
    if (file === undefined || file.text !== source) return undefined;
    const checker = program.getTypeChecker();
    const edits = [];
    let name = "__kumiDerived";
    while (source.includes(name)) name += "_";
    let importDerived = false;

    function computedCallee(call) {
        if (!ts.isIdentifier(call.expression) || call.arguments.length !== 1 || call.typeArguments !== undefined) return false;
        const read = call.arguments[0];
        if (!(ts.isArrowFunction(read) || ts.isFunctionExpression(read)) || read.parameters.length > 0) return false;
        let symbol = checker.getSymbolAtLocation(call.expression);
        if (symbol !== undefined && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
        return isComputedSymbol(symbol);
    }

    function visit(node) {
        if (ts.isJsxAttribute(node) && node.initializer !== undefined && ts.isJsxExpression(node.initializer)) {
            const binding = automaticBinding(ts, checker, node, program.getCompilerOptions());
            if (binding) {
                const expr = node.initializer.expression;
                const replacement = binding === "ref" ? expr.expression.getText(file) : name + "(() => (" + expr.getText(file) + "))";
                edits.push([expr.getStart(file), expr.end, replacement]);
                importDerived ||= binding === "derived";
                return;
            }
            const call = unwrap(ts, node.initializer.expression);
            // A custom component can distinguish a callback from a ref even when its types allow both.
            const tag = node.parent.parent.tagName;
            if (call && ts.isArrowFunction(call) && !call.parameters.length && !call.modifiers
                && ts.isIdentifier(tag) && ts.isIntrinsicJsxName(tag.text)) {
                const read = unwrap(ts, call.body);
                if (ts.isPropertyAccessExpression(read) && automaticBinding(ts, checker, node, program.getCompilerOptions(), read) === "ref") {
                    edits.push([call.getStart(file), call.end, read.expression.getText(file)]);
                    return;
                }
            }
            if (call !== undefined && ts.isCallExpression(call) && computedCallee(call)) {
                const signature = checker.getSignatureFromDeclaration(call.arguments[0]);
                const expected = checker.getContextualType(node.initializer.expression);
                if (signature !== undefined && expected !== undefined
                    && checker.isTypeAssignableTo(checker.getReturnTypeOfSignature(signature), expected)) {
                    importDerived = true;
                    edits.push([call.expression.getStart(file), call.expression.end, name]);
                }
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(file);
    if (edits.length === 0) return undefined;
    let output = source;
    for (const [start, end, replacement] of edits.sort(([left], [right]) => right - left)) output = output.slice(0, start) + replacement + output.slice(end);
    if (!importDerived) return output;
    return output + `\nimport { derived as ${name} } from "@kumi/core";\n`;
}
