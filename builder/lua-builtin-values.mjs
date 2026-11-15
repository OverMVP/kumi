const builtins = new Set(["Boolean", "Number", "String"]);

function valueExpression(ts, reference) {
    const parent = reference.parent;
    if ((ts.isPropertyAccessExpression(parent) && parent.name === reference)
        || (ts.isElementAccessExpression(parent) && parent.argumentExpression === reference && ts.isStringLiteralLike(reference))) {
        return parent;
    }
    return ts.isIdentifier(reference) ? reference : undefined;
}

function isDirectUse(ts, original) {
    let expression = original;
    while (expression.parent && ts.skipOuterExpressions(expression.parent) === original) expression = expression.parent;

    const parent = expression.parent;
    return parent?.expression === expression && (
        ts.isCallExpression(parent) || ts.isNewExpression(parent)
        || ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)
    );
}

function valueSymbol(ts, checker, reference) {
    const parent = reference.parent;
    if (ts.isBindingElement(parent) && !parent.dotDotDotToken && ts.isObjectBindingPattern(parent.parent)
        && (parent.propertyName ?? parent.name) === reference) {
        const input = checker.getTypeAtLocation(parent.parent);
        return checker.getPropertyOfType(input, reference.text);
    }

    const expression = valueExpression(ts, reference);
    if (!expression || isDirectUse(ts, expression) || ts.isWriteOnlyAccess(expression)) return undefined;
    return ts.isShorthandPropertyAssignment(parent) && parent.name === reference
        ? checker.getShorthandAssignmentValueSymbol(parent)
        : checker.getSymbolAtLocation(reference);
}

export function lintLuaBuiltinValues(ts, source, checker, report, program) {
    if (source.isDeclarationFile) return;

    function visit(node) {
        if (ts.isTypeNode(node)) return;
        if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && builtins.has(node.text)) {
            const declaration = valueSymbol(ts, checker, node)?.valueDeclaration;
            if (declaration && program.isSourceFileDefaultLibrary(declaration.getSourceFile())) {
                const name = node.text;
                report(node, "Lua requires a direct " + name + "(...) call. For a callback, use value => " + name + "(value).");
            }
        }
        ts.forEachChild(node, visit);
    }

    visit(source);
}
