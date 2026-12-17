import { isAbsolute, join, relative, sep } from "node:path";
import { lintReactiveJsx } from "./no-static-ref-read.mjs";

/** Use one TypeScript program for the addon's diagnostics and its reactive JSX checks. */
export function addonTypeDiagnostics(ts, workspace, checkReactive) {
    const diagnostics = [];
    const reactive = [];
    const config = ts.getParsedCommandLineOfConfigFile(join(workspace, "tsconfig.json"), { noEmit: true }, {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: issue => diagnostics.push(issue),
    });
    if (!config) return { diagnostics, reactive };
    const program = ts.createProgram({ rootNames: config.fileNames, options: config.options, projectReferences: config.projectReferences,
        configFileParsingDiagnostics: config.errors });
    diagnostics.push(...ts.getPreEmitDiagnostics(program));
    const toolingFile = join(workspace, "config", "eslint", "tsconfig.json");
    if (ts.sys.fileExists(toolingFile)) {
        const tooling = ts.getParsedCommandLineOfConfigFile(toolingFile, { noEmit: true }, {
            ...ts.sys, onUnRecoverableConfigFileDiagnostic: issue => diagnostics.push(issue),
        });
        if (tooling) {
            const toolingProgram = ts.createProgram({ rootNames: tooling.fileNames, options: tooling.options,
                configFileParsingDiagnostics: tooling.errors });
            diagnostics.push(...ts.getPreEmitDiagnostics(toolingProgram));
        }
    }
    const localReactiveRule = join(workspace, "config", "eslint", "reactivity", "reactive-jsx.rule.ts");
    if (!checkReactive || diagnostics.length || ts.sys.fileExists(localReactiveRule)) return { diagnostics, reactive };

    const root = join(workspace, "src");
    const sources = program.getSourceFiles().filter(source => {
        const path = relative(root, source.fileName);
        return !source.isDeclarationFile && !isAbsolute(path) && !path.startsWith(".." + sep);
    });
    const checker = program.getTypeChecker();
    lintReactiveJsx(ts, sources, checker, (node, message) => {
        const source = node.getSourceFile();
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        reactive.push(`${relative(workspace, source.fileName)}:${line + 1}:${character + 1}: error KUMI001: ${message}`);
    }, config.options);
    return { diagnostics, reactive };
}
