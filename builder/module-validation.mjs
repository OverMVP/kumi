export function moduleValidation(ts, { unwrap, error, decorated, storeSchedules }) {
    function validate(node, fieldPath = "") {
        node = unwrap(node);
        if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)
            || node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return;
        if (ts.isPropertyAccessExpression(node)) {
            validate(node.expression);
            return;
        }
        if (ts.isArrayLiteralExpression(node)) {
            for (const element of node.elements) validate(element, fieldPath + "[]");
            return;
        }
        if (fieldPath === ".scheduling.stores[]" && ts.isCallExpression(node) && ts.isIdentifier(node.expression)
            && storeSchedules.has(node.expression.text) && node.arguments.length === 2) {
            for (const argument of node.arguments) validate(argument);
            return;
        }
        if (ts.isObjectLiteralExpression(node)) {
            for (const field of node.properties) {
                if (ts.isShorthandPropertyAssignment(field) && !field.objectAssignmentInitializer) continue;
                if (!ts.isPropertyAssignment(field) || ts.isComputedPropertyName(field.name)) {
                    error(field, "Use static properties in @Module metadata");
                }
                validate(field.initializer, fieldPath + "." + field.name.text);
            }
            return;
        }
        error(node, "Use literals or named references in @Module metadata. Move function expressions and calls outside the declaration");
    }

    function unitFilters(argument) {
        if (argument === undefined) return {};
        const object = unwrap(argument);
        if (!ts.isObjectLiteralExpression(object)) error(argument, "@OnEvent filters must be an object literal");
        if (!object.properties.length) return {};
        if (object.properties.length !== 1) error(argument, "@OnEvent accepts either a unit or a units filter");
        const option = object.properties[0];
        if (!ts.isPropertyAssignment(option) || !["unit", "units"].includes(option.name.text)) {
            error(option, "@OnEvent filters must use a static unit or units property");
        }
        const selected = unwrap(option.initializer);
        const key = option.name.text;
        if (key === "units" && !ts.isArrayLiteralExpression(selected)) error(selected, "@OnEvent units must be an array literal");
        const list = key === "unit" ? [selected] : selected.elements;
        const units = list.map(element => {
            const value = unwrap(element);
            if (!ts.isStringLiteralLike(value) || value.text === "") error(value, "@OnEvent unit filters require nonempty string literals");
            return value.text;
        });
        const normalized = [...new Set(units.map(unit => unit.toLowerCase()))].sort();
        const strings = units.map(unit => JSON.stringify(unit));
        const value = key === "unit" ? strings[0] : "[" + strings.join(", ") + "]";
        return { normalized, options: "{ " + key + ": " + value + " }" };
    }

    function eventDeclaration(decorator, method) {
        validateMethod(method, "@OnEvent");
        const { call } = decorated(decorator);
        if (!call || call.arguments.length < 1 || call.arguments.length > 2) {
            error(decorator, "@OnEvent requires an event name and optional unit filters");
        }
        const event = unwrap(call.arguments[0]);
        if (!ts.isStringLiteralLike(event) || event.text === "") error(event, "@OnEvent requires a WoW event name string literal");
        const { normalized, options } = unitFilters(call.arguments[1]);
        const parameters = method.parameters.filter(parameter => !ts.isIdentifier(parameter.name) || parameter.name.text !== "this");
        const args = parameters.some(parameter => parameter.dotDotDotToken)
            ? "...payload" : parameters.map((_, index) => "__arg" + index).join(", ");
        return {
            key: JSON.stringify([event.text, normalized ?? null]),
            event: JSON.stringify(event.text),
            options,
            method: ts.isIdentifier(method.name) ? "." + method.name.text : "[" + JSON.stringify(method.name.text) + "]",
            args,
        };
    }

    function validateMethod(method, label) {
        if (!ts.isMethodDeclaration(method) || !method.body || method.asteriskToken
            || !ts.isIdentifier(method.name) && !ts.isStringLiteral(method.name)
            || ts.getModifiers(method)?.some(modifier => [ts.SyntaxKind.AbstractKeyword, ts.SyntaxKind.AsyncKeyword,
                ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.StaticKeyword].includes(modifier.kind))) {
            error(method, label + " requires a public synchronous instance method");
        }
    }

    return { validate, validateMethod, eventDeclaration };
}
