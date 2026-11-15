export function transformModuleDeclarations(ts, path, source, { rejectUnknown = false, onModule } = {}) {
    if (!/\.tsx?$/.test(path) || path.endsWith(".d.ts") || !source.includes("@")) return;
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
    const decorators = new Set();
    const moduleTypes = new Set();
    const constants = new Map();
    const imports = [];
    const changes = [];
    let loweredModule = "__kumiDefineModule";
    while (source.includes(loweredModule)) loweredModule += "_";

    for (const node of file.statements) {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === "@kumi/core") {
            const clause = node.importClause;
            const bindings = clause?.namedBindings;
            if (!clause || clause.isTypeOnly || !bindings || !ts.isNamedImports(bindings)) continue;
            const special = bindings.elements.filter(element => {
                const imported = (element.propertyName ?? element.name).text;
                if (element.isTypeOnly || (imported !== "Module" && imported !== "ModuleType")) return false;
                (imported === "Module" ? decorators : moduleTypes).add(element.name.text);
                return true;
            });
            if (special.length) imports.push({ node, clause, bindings, special });
        } else if (ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.Const) !== 0) {
            for (const declaration of node.declarationList.declarations) {
                if (ts.isIdentifier(declaration.name) && declaration.initializer) constants.set(declaration.name.text, declaration.initializer);
            }
        }
    }

    function error(node, message) {
        const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
        throw new Error(path + ":" + (line + 1) + ":" + (character + 1) + ": " + message);
    }

    function unwrap(node) {
        while (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) node = node.expression;
        return node;
    }

    function validate(node) {
        node = unwrap(node);
        if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)
            || node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return;
        if (ts.isPropertyAccessExpression(node)) {
            validate(node.expression);
            return;
        }
        if (ts.isArrayLiteralExpression(node)) {
            for (const element of node.elements) validate(element);
            return;
        }
        if (ts.isObjectLiteralExpression(node)) {
            for (const field of node.properties) {
                if (ts.isShorthandPropertyAssignment(field) && !field.objectAssignmentInitializer) continue;
                if (!ts.isPropertyAssignment(field) || ts.isComputedPropertyName(field.name)) {
                    error(field, "Use static properties in @Module metadata");
                }
                validate(field.initializer);
            }
            return;
        }
        error(node, "Use literals or named references in @Module metadata. Move function expressions and calls outside the declaration");
    }

    function lower(decorator, call) {
        const node = decorator.parent;
        if (!ts.isClassDeclaration(node) || node.parent !== file || !node.name || node.members.length) {
            error(decorator, "@Module requires an empty named top-level class");
        }
        if (ts.getDecorators(node)?.length !== 1) error(decorator, "@Module must be the only decorator on its class");
        const heritage = node.heritageClauses?.[0]?.types[0];
        if (node.heritageClauses?.length !== 1 || node.heritageClauses[0].token !== ts.SyntaxKind.ExtendsKeyword || !heritage
            || !ts.isIdentifier(heritage.expression) || !moduleTypes.has(heritage.expression.text) || heritage.typeArguments?.length !== 1) {
            error(node, "Extend ModuleType with the metadata type to infer public exports");
        }
        if (node.typeParameters?.length || ts.getModifiers(node)?.some(modifier =>
            modifier.kind !== ts.SyntaxKind.ExportKeyword && modifier.kind !== ts.SyntaxKind.DefaultKeyword)) {
            error(node, "Use an ordinary class declaration for @Module");
        }
        if (call.arguments.length !== 1) error(decorator, "@Module expects one metadata object");
        const argument = call.arguments[0];
        const expression = unwrap(argument);
        const declaration = ts.isIdentifier(expression) ? constants.get(expression.text) : expression;
        if (!declaration || !ts.isObjectLiteralExpression(unwrap(declaration))) {
            error(argument, "Pass a metadata object or a top-level const object to @Module");
        }
        validate(declaration);
        const modifiers = ts.getModifiers(node);
        const exported = modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
        const isDefault = modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DefaultKeyword);
        const name = node.name.text;
        const statement = (exported && !isDefault ? "export " : "") + "const " + name + " = " + loweredModule
            + "(" + argument.getText(file) + ");";
        changes.push([node.getStart(file), node.end, statement + (isDefault ? "\nexport default " + name + ";" : "")]);
        const { line } = file.getLineAndCharacterOfPosition(decorator.getStart(file));
        onModule?.({ name, path, line: line + 1, definition: unwrap(declaration).getText(file) });
    }

    function visit(node) {
        if (ts.isDecorator(node)) {
            const expression = node.expression;
            if (ts.isCallExpression(expression) && ts.isIdentifier(expression.expression) && decorators.has(expression.expression.text)) {
                lower(node, expression);
            } else if (rejectUnknown) {
                error(node, "Unsupported WoW decorator. Import @Module from @kumi/core for module declarations");
            }
        }
        ts.forEachChild(node, visit);
    }

    visit(file);
    if (!changes.length) return;

    imports.forEach(({ node, clause, bindings, special }, index) => {
        const rest = bindings.elements.filter(element => !special.includes(element)).map(element => element.getText(file));
        if (index === 0) rest.push("defineModule as " + loweredModule);
        const names = [clause.name?.text, rest.length ? "{ " + rest.join(", ") + " }" : undefined].filter(Boolean).join(", ");
        changes.push([node.getStart(file), node.end, names ? 'import ' + names + ' from "@kumi/core";' : ""]);
    });
    let output = source;
    for (const [start, end, replacement] of changes.sort(([left], [right]) => right - left)) {
        output = output.slice(0, start) + replacement + output.slice(end);
    }
    return output;
}

export function viteModuleDeclarations(ts) {
    return {
        name: "kumi-module-declarations",
        enforce: "pre",
        transform(source, id) {
            return transformModuleDeclarations(ts, id.split("?", 1)[0], source);
        },
    };
}
