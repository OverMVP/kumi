import { automaticBinding } from "./jsx-bindings.mjs";

// Inline `computed(() => value)` in a JSX attribute becomes `derived(() => value)` when the attribute also takes the
// plain value, which marks it as a binding. A binding reads its value once per update, so the computed's node,
// versions only cost memory. Shared or externally visible computed values stay intact.

function unwrap(ts, expression) {
    while (expression && ts.isParenthesizedExpression(expression)) expression = expression.expression;
    return expression;
}

export function transformJsxGetters(ts, path, source, { program, isComputedSymbol, bindingModule }) {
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

    // A block-local alias may disappear only when its sole consumer is a
    // native binding. Count shorthand reads and captures, including type uses.
    let references;
    function singleAlias(id, attr) {
        const symbol = checker.getSymbolAtLocation(id);
        const decl = symbol?.valueDeclaration;
        if (!decl || !ts.isVariableDeclaration(decl) || !ts.isIdentifier(decl.name)
            || !(decl.parent.flags & ts.NodeFlags.Const) || !ts.isBlock(decl.parent.parent.parent)
            || decl.end >= id.pos || decl.getSourceFile() !== file) return;
        const call = unwrap(ts, decl.initializer);
        if (!call || !ts.isCallExpression(call) || !computedCallee(call)) return;
        const read = unwrap(ts, call.arguments[0].body);
        const binding = automaticBinding(ts, checker, attr, program.getCompilerOptions(), read);
        if (!binding || decl.type) return;
        if (binding === "ref") {
            const source = checker.getSymbolAtLocation(read.expression)?.valueDeclaration;
            if (!source || source.end > decl.pos) return;
        } else {
            // A captured selection may be read by many rows. Keep its shared cache.
            const owner = node => ts.findAncestor(node, ts.isFunctionLike);
            if (owner(decl) !== owner(attr)) return;
        }
        if (!references) {
            references = new Map();
            function count(child) {
                if (ts.isIdentifier(child)) {
                    const ref = ts.isShorthandPropertyAssignment(child.parent)
                        ? checker.getShorthandAssignmentValueSymbol(child.parent) : checker.getSymbolAtLocation(child);
                    if (ref) references.set(ref, (references.get(ref) ?? 0) + 1);
                }
                ts.forEachChild(child, count);
            }
            count(file);
        }
        if (references.get(symbol) !== 2) return;
        if (binding === "derived") {
            importDerived = true;
            edits.push([call.expression.getStart(file), call.expression.end, name]);
        } else {
            edits.push([call.getStart(file), call.end, read.expression.getText(file)]);
        }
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
            if (call && ts.isIdentifier(call) && ts.isIdentifier(tag) && ts.isIntrinsicJsxName(tag.text)) singleAlias(call, node);
            if (call && ts.isArrowFunction(call) && !call.parameters.length && !call.modifiers
                && ts.isIdentifier(tag) && ts.isIntrinsicJsxName(tag.text)) {
                const read = unwrap(ts, call.body);
                if (ts.isPropertyAccessExpression(read) && automaticBinding(ts, checker, node, program.getCompilerOptions(), read) === "ref") {
                    edits.push([call.getStart(file), call.end, read.expression.getText(file)]);
                    return;
                }
            }
            if (call !== undefined && ts.isCallExpression(call) && computedCallee(call)) {
                const read = unwrap(ts, call.arguments[0].body);
                if (ts.isIdentifier(tag) && ts.isIntrinsicJsxName(tag.text) && ts.isPropertyAccessExpression(read)
                    && automaticBinding(ts, checker, node, program.getCompilerOptions(), read) === "ref") {
                    edits.push([call.getStart(file), call.end, read.expression.getText(file)]);
                    return;
                }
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
    return output + `\nimport { derived as ${name} } from ${JSON.stringify(bindingModule)};\n`;
}
