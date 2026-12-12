import ts from "typescript";
import type { TSESTree } from "@typescript-eslint/utils";
import { analyze, createRule, normalizePath, projectRoot } from "../analysis.ts";

const reachableByProgram = new WeakMap<ts.Program, Set<string>>();
const devtoolsByProgram = new WeakMap<ts.Program, ts.Symbol | null>();

function runtimeImport(node: ts.Node): node is ts.ImportDeclaration | ts.ExportDeclaration {
    if (ts.isExportDeclaration(node))
        return (
            !node.isTypeOnly &&
            (node.exportClause === undefined ||
                !ts.isNamedExports(node.exportClause) ||
                node.exportClause.elements.length === 0 ||
                node.exportClause.elements.some((element) => !element.isTypeOnly))
        );
    if (!ts.isImportDeclaration(node)) return false;
    const clause = node.importClause;
    if (clause?.isTypeOnly) return false;
    const bindings = clause?.namedBindings;
    return (
        clause?.name !== undefined ||
        bindings === undefined ||
        !ts.isNamedImports(bindings) ||
        bindings.elements.length === 0 ||
        bindings.elements.some((element) => !element.isTypeOnly)
    );
}

export default createRule({
    name: "release-devtools",
    meta: {
        type: "problem",
        docs: { description: "Keep development tools outside the release entry and plugin dependency graphs." },
        schema: [],
        messages: {
            release:
                "This runtime devtools dependency is reachable from a release entry. Move it into the devEntry-only graph.",
        },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        const { program } = analysis;
        let devtools = devtoolsByProgram.get(program);
        if (devtools === undefined) {
            const resolved = ts.resolveModuleName(
                "@kumi/devtools",
                context.filename,
                program.getCompilerOptions(),
                ts.sys,
            ).resolvedModule;
            const source = resolved === undefined ? undefined : program.getSourceFile(resolved.resolvedFileName);
            devtools = source === undefined ? null : (analysis.checker.getSymbolAtLocation(source) ?? null);
            devtoolsByProgram.set(program, devtools);
        }
        let reachable = reachableByProgram.get(program);
        if (reachable === undefined) {
            reachable = new Set<string>();
            reachableByProgram.set(program, reachable);
            const root = projectRoot(context);
            const roots = [root + "/src/app/main.ts"];
            const registry = program.getSourceFile(root + "/build/kumi/plugins.d.ts");
            if (registry !== undefined) {
                function entries(node: ts.Node) {
                    if (
                        ts.isImportTypeNode(node) &&
                        ts.isLiteralTypeNode(node.argument) &&
                        ts.isStringLiteral(node.argument.literal)
                    ) {
                        const resolved = ts.resolveModuleName(
                            node.argument.literal.text,
                            registry!.fileName,
                            program.getCompilerOptions(),
                            ts.sys,
                        ).resolvedModule;
                        if (resolved !== undefined) roots.push(resolved.resolvedFileName);
                    }
                    ts.forEachChild(node, entries);
                }
                entries(registry);
            }
            const configFile = root + "/kumi.config.ts";
            const configText = ts.sys.readFile(configFile);
            if (registry === undefined && configText !== undefined) {
                const config = ts.createSourceFile(configFile, configText, ts.ScriptTarget.Latest, true);
                function plugins(node: ts.Node) {
                    if (
                        ts.isPropertyAssignment(node) &&
                        (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
                        node.name.text === "plugins" &&
                        ts.isObjectLiteralExpression(node.initializer)
                    ) {
                        for (const plugin of node.initializer.properties) {
                            if (!ts.isPropertyAssignment(plugin) || !ts.isObjectLiteralExpression(plugin.initializer))
                                continue;
                            for (const field of plugin.initializer.properties) {
                                if (
                                    ts.isPropertyAssignment(field) &&
                                    (ts.isIdentifier(field.name) || ts.isStringLiteral(field.name)) &&
                                    field.name.text === "module" &&
                                    ts.isStringLiteral(field.initializer)
                                ) {
                                    roots.push(root + "/" + field.initializer.text);
                                }
                            }
                        }
                    } else ts.forEachChild(node, plugins);
                }
                for (const statement of config.statements)
                    if (ts.isExportAssignment(statement)) plugins(statement.expression);
            }
            const queue = roots.slice();
            for (let index = 0; index < queue.length; index++) {
                const path = queue[index];
                const key = normalizePath(path);
                if (reachable.has(key)) continue;
                reachable.add(key);
                const source = program.getSourceFile(path);
                if (source === undefined) continue;
                for (const statement of source.statements) {
                    if (
                        !runtimeImport(statement) ||
                        statement.moduleSpecifier === undefined ||
                        !ts.isStringLiteral(statement.moduleSpecifier)
                    )
                        continue;
                    const resolved = ts.resolveModuleName(
                        statement.moduleSpecifier.text,
                        source.fileName,
                        program.getCompilerOptions(),
                        ts.sys,
                    ).resolvedModule;
                    if (resolved !== undefined && !resolved.isExternalLibraryImport)
                        queue.push(resolved.resolvedFileName);
                }
            }
        }
        const releaseSource = reachable.has(normalizePath(context.filename));
        function check(
            node: TSESTree.ImportDeclaration | TSESTree.ExportNamedDeclaration | TSESTree.ExportAllDeclaration,
        ) {
            if (!releaseSource || !runtimeImport(analysis.toTs(node)) || node.source === null) return;
            if (
                node.source.value === "@kumi/devtools" ||
                (devtools !== null && analysis.symbol(node.source) === devtools)
            ) {
                context.report({ node: node.source, messageId: "release" });
            }
        }
        return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check };
    },
});
