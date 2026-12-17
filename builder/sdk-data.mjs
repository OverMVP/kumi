import { readFileSync } from "node:fs";

// Share pure SDK parsers between the compiler and Lua. No addon code or project configuration is evaluated.
export async function sdkDataModule(ts, path) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
    });
    return import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
}
