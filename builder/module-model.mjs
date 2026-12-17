const moduleMarkers = new Set(["Module", "ModuleType", "Injectable", "Inject"]);

export function moduleModel(ts, file, checker, isMarkerSymbol) {
    const constants = new Map();
    const imports = new Map();
    const storeSchedules = new Set();
    const markerImports = [];

    for (const node of file.statements) {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            const clause = node.importClause;
            const bindings = clause?.namedBindings;
            if (!clause || clause.isTypeOnly || !bindings || !ts.isNamedImports(bindings)) continue;
            if (node.moduleSpecifier.text === "@kumi/core") {
                for (const binding of bindings.elements) {
                    if (!binding.isTypeOnly && (binding.propertyName ?? binding.name).text === "scheduleStore") {
                        storeSchedules.add(binding.name.text);
                    }
                }
            }
            const special = bindings.elements.filter(element => markerImport(element) !== undefined);
            if (special.length) {
                markerImports.push({ node, clause, bindings, special });
                for (const element of special) imports.set(element.name.text, markerImport(element));
            }
        } else if (ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.Const) !== 0) {
            for (const declaration of node.declarationList.declarations) {
                if (ts.isIdentifier(declaration.name) && declaration.initializer) constants.set(declaration.name.text, declaration.initializer);
            }
        }
    }

    function markerImport(node) {
        if (ts.isTypeOnlyImportOrExportDeclaration(node)) return;
        const declaration = node.parent.parent.parent;
        if (!ts.isImportDeclaration(declaration)) return;
        const imported = (node.propertyName ?? node.name).text;
        const recognized = declaration.moduleSpecifier.text === "@kumi/core" && moduleMarkers.has(imported)
            || declaration.moduleSpecifier.text === "@kumi/wow" && imported === "OnEvent";
        if (!recognized) return;
        if (isMarkerSymbol && (!checker || !isMarkerSymbol(checker.getAliasedSymbol(checker.getSymbolAtLocation(node.name)), imported))) return;
        return imported;
    }

    function marker(identifier) {
        if (!ts.isIdentifier(identifier)) return;
        if (checker === undefined) return imports.get(identifier.text);
        const declaration = checker.getSymbolAtLocation(identifier)?.declarations?.find(ts.isImportSpecifier);
        if (declaration !== undefined) return markerImport(declaration);
    }

    function decorated(node) {
        const expression = node.expression;
        const call = ts.isCallExpression(expression) ? expression : undefined;
        return { call, name: marker(call?.expression ?? expression) };
    }

    return { constants, storeSchedules, markerImports, marker, decorated };
}
