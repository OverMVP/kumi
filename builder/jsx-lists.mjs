import { transformJsxForm } from "./jsx-form.mjs";

export function transformJsx(ts, path, source) {
    const form = transformJsxForm(ts, path, source);
    return transformJsxLists(ts, path, form ?? source) ?? form;
}

function unwrap(ts, expression) {
    while (expression && ts.isParenthesizedExpression(expression)) expression = expression.expression;
    return expression;
}

export function getReactiveMap(ts, node) {
    if (!ts.isJsxExpression(node) || !(ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) return;
    const call = unwrap(ts, node.expression);
    if (!call || !ts.isCallExpression(call) || ts.isOptionalChain(call)) return;
    const member = call.expression;
    if (!ts.isPropertyAccessExpression(member) || member.name.text !== "map") return;
    const array = member.expression;
    const receiver = unwrap(ts, array);
    if (ts.isOptionalChain(receiver)) return;
    const ref = ts.isPropertyAccessExpression(receiver) && receiver.name.text === "value";
    if (ref || ts.isCallExpression(receiver)) return { call, array };
}

function isJsx(ts, node) {
    return ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node);
}

function containsJsx(ts, node) {
    return isJsx(ts, node) || ts.forEachChild(node, child => containsJsx(ts, child));
}

function addBindings(ts, binding, names) {
    if (ts.isIdentifier(binding)) {
        names.add(binding.text);
        return;
    }
    for (const element of binding.elements) if (ts.isBindingElement(element)) addBindings(ts, element.name, names);
}

function returnedRow(ts, body, locals) {
    if (!ts.isBlock(body)) return unwrap(ts, body);

    const returns = [];
    function visit(node) {
        if (ts.isReturnStatement(node)) {
            returns.push(node);
            return;
        }
        if (ts.isVariableDeclarationList(node) && !(node.flags & ts.NodeFlags.BlockScoped)) {
            for (const declaration of node.declarations) addBindings(ts, declaration.name, locals);
        }
        if (!ts.isFunctionLike(node) && !ts.isClassLike(node)) ts.forEachChild(node, visit);
    }
    ts.forEachChild(body, visit);

    if (returns.length !== 1 || returns[0].parent !== body) return;
    for (const statement of body.statements) {
        if (ts.isVariableStatement(statement)) {
            for (const declaration of statement.declarationList.declarations) addBindings(ts, declaration.name, locals);
        } else if (statement.name && ts.isIdentifier(statement.name)) {
            locals.add(statement.name.text);
        }
    }
    return unwrap(ts, returns[0].expression);
}

function refersToLocal(ts, node, locals) {
    if (ts.isIdentifier(node) && locals.has(node.text)) {
        const parent = node.parent;
        if (!((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) && parent.name === node)) return true;
    }
    return ts.forEachChild(node, child => refersToLocal(ts, child, locals));
}

function canCopyParameter(ts, parameter) {
    if (parameter.initializer || parameter.dotDotDotToken) return false;
    return ts.isIdentifier(parameter.name) || parameter.name.elements.every(element => ts.isOmittedExpression(element)
        || (!element.propertyName || !ts.isComputedPropertyName(element.propertyName)) && canCopyParameter(ts, element));
}

function extractRow(ts, file, call, report) {
    const original = call.arguments[0];
    const callback = unwrap(ts, original);
    if (!callback || !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) return;

    const locals = new Set();
    const row = returnedRow(ts, callback.body, locals);
    if (!row || !(ts.isJsxElement(row) || ts.isJsxSelfClosingElement(row))) {
        if (containsJsx(ts, callback.body)) report(callback.body, "Return one JSX element with an explicit key directly from the reactive map callback");
        return;
    }
    if (!ts.isArrowFunction(callback) || call.arguments.length !== 1 || callback.modifiers?.length
        || callback.typeParameters?.length || callback.parameters.length > 2 || !callback.parameters.every(param => canCopyParameter(ts, param))) {
        report(callback, "Use an arrow callback with item and optional index parameters that returns the keyed JSX row directly");
    }

    const opening = ts.isJsxElement(row) ? row.openingElement : row;
    const attributes = opening.attributes.properties;
    const keys = attributes.filter(attr => ts.isJsxAttribute(attr) && ts.isIdentifier(attr.name) && attr.name.text === "key");
    if (keys.length !== 1 || attributes.slice(attributes.indexOf(keys[0]) + 1).some(ts.isJsxSpreadAttribute)) {
        report(opening, "Give the reactive map row one explicit key after any spread attributes");
    }
    const initializer = keys[0].initializer;
    if (!initializer) report(keys[0], "Give the reactive map row a string or numeric key");

    let key;
    if (ts.isStringLiteral(initializer) && !initializer.text.includes("&")) {
        key = JSON.stringify(initializer.text);
    } else if (ts.isJsxExpression(initializer) && initializer.expression && !containsJsx(ts, initializer.expression)) {
        if (locals.size && refersToLocal(ts, initializer.expression, locals)) {
            report(initializer, "Derive the reactive map key from its parameters or the enclosing scope");
        }
        key = initializer.expression.getText(file);
    } else {
        report(initializer, "Use a string or numeric expression for the reactive map key");
    }
    return { original, callback, initializer, key };
}

/** Defer direct reactive JSX map children to the mounted list. */
export function transformJsxLists(ts, path, source) {
    if (!path.endsWith(".tsx") || !source.includes("map")) return;
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const maps = [];
    const names = new Set();

    function visit(node) {
        if (ts.isIdentifier(node)) names.add(node.text);
        const mapping = getReactiveMap(ts, node);
        if (mapping) maps.push(mapping);
        ts.forEachChild(node, visit);
    }
    visit(file);
    if (maps.length === 0) return;

    function uniqueName(name) {
        while (names.has(name)) name += "_";
        names.add(name);
        return name;
    }

    function report(node, message) {
        const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
        throw new Error(`${path}:${line + 1}:${character + 1}: ${message}`);
    }

    const map = uniqueName("__kumiJsxMap");
    const list = uniqueName("__kumiJsxList");
    const item = uniqueName("__kumiItem");
    const index = uniqueName("__kumiIndex");
    const key = uniqueName("__kumiKey");
    const edits = [];
    let hasMap = false;
    let hasList = false;

    function insert(offset, text) {
        edits.push([offset, offset, text]);
    }

    for (const { call, array } of maps) {
        const row = extractRow(ts, file, call, report);
        if (!row) {
            hasList = true;
            insert(call.getStart(file), list + "(() => ");
            insert(call.end, ")");
            continue;
        }

        hasMap = true;
        const { original, callback, initializer } = row;
        const params = callback.parameters;
        const usesIndex = params.length === 2;
        // Edit around the original receiver and render body so nested list edits keep their source offsets.
        insert(call.getStart(file), map + "(() => (");
        edits.push([array.end, original.getStart(file), `), (${params.map(param => param.getText(file)).join(", ")}) => (${row.key}), `]);
        edits.push([initializer.getStart(file), initializer.end, `{${key}}`]);
        insert(original.end, `, ${usesIndex}`);

        const extra = [item, index, key].slice(params.length).join(", ");
        if (callback.getFirstToken(file).kind === ts.SyntaxKind.OpenParenToken) {
            const separator = params.length && !params.hasTrailingComma ? ", " : "";
            insert(params.end, separator + extra);
        } else {
            insert(params[0].getStart(file), "(");
            insert(params.end, `, ${extra})`);
        }
    }

    let output = source;
    for (const [start, end, replacement] of edits.sort(([left], [right]) => right - left)) {
        output = output.slice(0, start) + replacement + output.slice(end);
    }
    const imports = [];
    if (hasMap) imports.push(`jsxMap as ${map}`);
    if (hasList) imports.push(`jsxList as ${list}`);
    return output + `\nimport { ${imports.join(", ")} } from "@kumi/core";\n`;
}

export function viteJsxLists(ts) {
    return {
        name: "kumi-jsx-lists",
        enforce: "pre",
        transform(source, id) {
            return transformJsx(ts, id.split("?", 1)[0], source);
        },
    };
}
