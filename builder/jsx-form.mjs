/** Delay JSX children of the imported Form component until its context is installed. */
export function transformJsxForm(ts, path, source) {
    if (!path.endsWith(".tsx") || !source.includes("@kumi/form")) return;
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const forms = new Set();
    const namespaces = new Set();

    for (const statement of file.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)
            || statement.moduleSpecifier.text !== "@kumi/form" || statement.importClause?.isTypeOnly) continue;
        const bindings = statement.importClause?.namedBindings;
        if (!bindings) continue;
        if (ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
        if (ts.isNamedImports(bindings)) {
            for (const binding of bindings.elements) {
                if (!binding.isTypeOnly && (binding.propertyName ?? binding.name).text === "Form") forms.add(binding.name.text);
            }
        }
    }
    if (forms.size === 0 && namespaces.size === 0) return;

    function isForm(tag) {
        return ts.isIdentifier(tag) ? forms.has(tag.text)
            : ts.isPropertyAccessExpression(tag) && ts.isIdentifier(tag.expression)
                && namespaces.has(tag.expression.text) && tag.name.text === "Form";
    }

    function unwrap(expression) {
        while (expression && ts.isParenthesizedExpression(expression)) expression = expression.expression;
        return expression;
    }

    function isCallback(expression) {
        return expression && (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression));
    }

    function checkChildren(children) {
        for (const child of children) {
            const element = ts.isJsxExpression(child) ? unwrap(child.expression) : child;
            if (isCallback(element)) {
                const { line, character } = file.getLineAndCharacterOfPosition(element.getStart(file));
                throw new Error(`${path}:${line + 1}:${character + 1}: Pass a Form render callback as its only child`);
            }
            if (element && ts.isJsxFragment(element)) checkChildren(element.children);
        }
    }

    function checkReturnedFragment(expression) {
        const fragment = unwrap(expression);
        if (fragment && ts.isJsxFragment(fragment)) checkChildren(fragment.children);
    }

    function checkCallback(callback) {
        if (ts.isBlock(callback.body)) {
            for (const statement of callback.body.statements) {
                if (ts.isReturnStatement(statement)) checkReturnedFragment(statement.expression);
            }
        } else {
            checkReturnedFragment(callback.body);
        }
    }

    const inserts = [];
    function visit(node) {
        if (ts.isJsxElement(node) && isForm(node.openingElement.tagName)) {
            const children = node.children.filter(child => ts.isJsxText(child)
                ? child.text.trim().length > 0 : !ts.isJsxExpression(child) || child.expression !== undefined);
            const child = children.length === 1 && ts.isJsxExpression(children[0]) ? children[0].expression : undefined;
            const legacy = node.openingElement.attributes.properties.some(prop => ts.isJsxAttribute(prop)
                && ts.isIdentifier(prop.name) && prop.name.text === "form");
            const callback = unwrap(child);
            const renderProp = isCallback(callback) || legacy && child && ts.isIdentifier(child);
            if (isCallback(callback)) checkCallback(callback);
            else if (!renderProp) checkChildren(children);
            if (children.length > 0 && !renderProp) {
                const only = children.length === 1 ? children[0] : undefined;
                const direct = only && (ts.isJsxElement(only) || ts.isJsxSelfClosingElement(only) || ts.isJsxFragment(only));
                const start = direct ? "{() => " : "{() => <>";
                const end = direct ? "}" : "</>}";
                inserts.push([node.openingElement.end, start], [node.closingElement.getStart(file), end]);
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(file);
    if (inserts.length === 0) return;

    let output = source;
    for (const [offset, text] of inserts.sort(([left], [right]) => right - left)) {
        output = output.slice(0, offset) + text + output.slice(offset);
    }
    return output;
}
