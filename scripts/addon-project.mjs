import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import postcss from "postcss";
import { compile } from "sass";
import { prepareCssMaskImages } from "../builder/css-mask-assets.mjs";
import { compileLocalStyleModule, readStyleBreakpoints, readStyleTokens } from "../builder/style-modules.mjs";
import { addonTypeDiagnostics } from "../builder/addon-type-diagnostics.mjs";
import { buildProject, interfaceFor, readProject, writePluginSources } from "./addon-build.mjs";

function readCss(file) {
    const css = file.endsWith(".scss") ? compile(file).css : readFileSync(file, "utf8");
    return postcss.parse(css, { from: file });
}

function writeGenerated(file, text) {
    if (existsSync(file) && readFileSync(file, "utf8") === text) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
}

function prepareStyles(workspace, addonName) {
    const source = join(workspace, "src");
    const styles = join(workspace, "build", "styles");
    const tokensSource = join(source, "shared", "styles", "tokens.css");
    const tokens = existsSync(tokensSource) ? readStyleTokens(readCss(tokensSource)) : new Map();
    const breakpointsSource = join(source, "shared", "styles", "breakpoints.tokens.scss");
    const breakpoints = existsSync(breakpointsSource)
        ? readStyleBreakpoints(readCss(breakpointsSource))
        : new Map([[0, "base"]]);
    const breakpointValues = Object.fromEntries([...breakpoints].map(([width, name]) => [name, width]));
    writeGenerated(join(styles, "shared", "styles", "breakpoints.ts"),
        "export default " + JSON.stringify(breakpointValues) + " as const;\n");

    const styleOutputs = new Map();
    const styleMaskAssets = new Map();
    for (const entry of readdirSync(source, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !/\.module\.(css|scss)$/u.test(entry.name)) continue;
        const path = join(entry.parentPath, entry.name);
        const output = relative(source, path).replace(/\.module\.(css|scss)$/u, ".ts");
        if (styleOutputs.has(output)) throw new Error(`Style modules ${styleOutputs.get(output)} and ${path} have the same import name`);
        styleOutputs.set(output, path);
        const classes = compileLocalStyleModule(readCss(path), breakpoints, tokens);
        prepareCssMaskImages(classes, addonName, styleMaskAssets);
        writeGenerated(join(styles, output),
            'import type { StyleClass } from "@kumi/core";\n' +
            "export default " + JSON.stringify(classes, null, 2) + " satisfies Record<string, StyleClass>;\n");
    }
    return { styleVariables: tokens, styleMaskAssets };
}

function prepareProject(workspace, project, pack) {
    const styles = prepareStyles(workspace, project.name);
    if (!existsSync(join(workspace, "build", "types", "wow-api.d.ts"))) pack(["wow-api"]);
    if (existsSync(join(workspace, "src", "app", "routes"))) pack(["routes"]);
    return styles;
}

function projectTool(workspace, packageName, command) {
    const require = createRequire(join(workspace, "package.json"));
    const file = require.resolve(packageName + "/package.json");
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    const entry = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.[command];
    if (typeof entry !== "string") throw new Error(`The project needs the ${packageName} package`);
    return join(dirname(file), entry);
}

export async function checkAddon(workspace, args, pack, run) {
    const { values } = parseArgs({ args, options: { "types-only": { type: "boolean" } } });
    const project = await readProject(workspace);
    prepareProject(workspace, project, pack);
    await writePluginSources(workspace, project);
    const ts = createRequire(join(workspace, "package.json"))("typescript");
    const { diagnostics, reactive } = addonTypeDiagnostics(ts, workspace, !values["types-only"]);
    if (diagnostics.length || reactive.length) {
        const host = { getCurrentDirectory: () => workspace, getCanonicalFileName: path => path, getNewLine: () => "\n" };
        if (diagnostics.length) console.error(ts.formatDiagnostics(diagnostics, host).trimEnd());
        for (const issue of reactive) console.error(issue);
        return false;
    }
    if (!values["types-only"]) {
        run(process.execPath, ["--v8-pool-size=1", projectTool(workspace, "eslint", "eslint"), "src"]);
    }
    return true;
}

export async function buildAddon(workspace, args, pack) {
    const { values } = parseArgs({ args, options: { target: { type: "string" }, toc: { type: "string" }, mode: { type: "string" } } });
    const target = values.target ?? "retail";
    const mode = values.mode ?? "release";
    if (target !== "retail" && target !== "forever") throw new Error("Expected --target retail or --target forever");
    if (mode !== "dev" && mode !== "release") throw new Error("Expected --mode dev or --mode release");
    if (values.toc !== undefined && (!/^[1-9][0-9]*$/u.test(values.toc) || !Number.isSafeInteger(Number(values.toc)))) {
        throw new Error("Expected a positive interface number after --toc");
    }
    const project = await readProject(workspace);
    const styles = prepareProject(workspace, project, pack);
    await buildProject(workspace, { ...project, ...styles }, interfaceFor(project, target, values.toc), pack, mode);
}
