import { basename, isAbsolute, relative, sep } from "node:path";

function identifiers(ts, nodes) {
    const names = new Set();
    function visit(node) {
        if (ts.isIdentifier(node)) names.add(node.text);
        ts.forEachChild(node, visit);
    }
    for (const node of nodes) visit(node);
    return names;
}

function importNames(ts, { importClause }) {
    const names = [];
    if (importClause?.name) names.push(importClause.name.text);
    const bindings = importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) names.push(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) names.push(...bindings.elements.map(({ name }) => name.text));
    return names;
}

export function useNativeRoutes(ts, host, routesDir) {
    const { readFile } = host;
    host.readFile = path => {
        const text = readFile(path);
        if (text === undefined || basename(path) !== "page.tsx") return text;
        const route = relative(routesDir, path);
        if (isAbsolute(route) || route.split(sep)[0] === "..") return text;

        const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
        const preview = file.statements.find(statement => ts.isVariableStatement(statement)
            && statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)
            && statement.declarationList.declarations.length === 1
            && statement.declarationList.declarations.some(({ name }) => ts.isIdentifier(name) && name.text === "preview"));
        if (!preview) return text;

        const imports = file.statements.filter(ts.isImportDeclaration);
        const browserNames = identifiers(ts, [preview]);
        const nativeNames = identifiers(ts, file.statements.filter(node => node !== preview && !ts.isImportDeclaration(node)));
        const browserImports = imports.filter(statement => {
            const names = importNames(ts, statement);
            return names.length > 0 && names.every(name => browserNames.has(name) && !nativeNames.has(name));
        });
        // Keep offsets stable so diagnostics still point to the source file.
        return [preview, ...browserImports].reduce((source, node) => {
            const start = node.getStart(file);
            return source.slice(0, start) + source.slice(start, node.end).replace(/[^\r\n]/g, " ") + source.slice(node.end);
        }, text);
    };
    return host;
}
