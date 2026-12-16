import { relative, resolve, sep } from "node:path";
import ts from "typescript";

// The platform adapter composes the portable layers. Public barrels obey the same rules.
const allowed = new Map(Object.entries({
    src: ["utils"], utils: ["src"], animation: ["src", "utils"], motion: ["src"],
    state: ["src"], form: ["src", "state"], router: ["src"], search: ["src"],
    validate: [], translate: [], devtools: ["src", "wow"],
    wow: ["src", "utils", "animation", "router", "state"], ui: ["src", "wow"],
}));

function layer(root, path) {
    return relative(root, path).split(sep)[0];
}

export function checkSdkBoundaries(program, root = resolve(".")) {
    const checker = program.getTypeChecker();
    const errors = [];
    for (const file of program.getSourceFiles()) {
        const source = layer(root, file.fileName);
        if (file.isDeclarationFile || !allowed.has(source)) continue;
        function visit(node) {
            if (ts.isStringLiteral(node)) {
                const parent = node.parent;
                if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)
                    || ts.isExternalModuleReference(parent) || ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)
                    || ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword) {
                    const target = checker.getSymbolAtLocation(node)?.getDeclarations()?.[0]?.getSourceFile();
                    if (target === undefined) return; // tsc reports unresolved modules
                    if (source === "wow" && node.text === "@kumi/wow-generated" && target.isDeclarationFile) return;
                    if (source === "src" && ts.isLiteralTypeNode(parent) && node.text === "../animation/spec") return;
                    const dependency = layer(root, target.fileName);
                    if (dependency !== source && !allowed.get(source).includes(dependency)) {
                        const { line } = file.getLineAndCharacterOfPosition(node.getStart());
                        errors.push(relative(root, file.fileName) + ":" + (line + 1) + " forbidden SDK dependency " + source + " -> " + dependency + " (" + node.text + ")");
                    }
                }
            } else ts.forEachChild(node, visit);
        }
        visit(file);
        for (const diagnostic of program.getSemanticDiagnostics(file)) {
            if ([6133, 6192, 6196, 6198, 6199].includes(diagnostic.code)) {
                const { line } = file.getLineAndCharacterOfPosition(diagnostic.start);
                errors.push(relative(root, file.fileName) + ":" + (line + 1) + " TS" + diagnostic.code + " " + ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
            }
        }
    }
    return errors;
}
