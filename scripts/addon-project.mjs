import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import postcss from "postcss";
import { compile } from "sass";
import { compileLocalStyleModule, readStyleBreakpoints } from "../builder/style-modules.mjs";
import { buildLazyAddons, cleanLazyOutputs, readLazyModules } from "./addon-lazy-build.mjs";

function readCss(file) {
    return postcss.parse(compile(file).css, { from: file });
}

function writeGenerated(file, text) {
    if (existsSync(file) && readFileSync(file, "utf8") === text) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
}

function prepareStyles(workspace) {
    const source = join(workspace, "src");
    const styles = join(workspace, "build", "styles");
    const breakpointsSource = join(source, "shared", "styles", "breakpoints.tokens.scss");
    const breakpoints = existsSync(breakpointsSource)
        ? readStyleBreakpoints(readCss(breakpointsSource))
        : new Map([[0, "base"]]);
    const breakpointValues = Object.fromEntries([...breakpoints].map(([width, name]) => [name, width]));
    writeGenerated(join(styles, "shared", "styles", "breakpoints.ts"),
        "export default " + JSON.stringify(breakpointValues) + " as const;\n");

    for (const entry of readdirSync(source, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith(".module.scss")) continue;
        const path = join(entry.parentPath, entry.name);
        const classes = compileLocalStyleModule(readCss(path), breakpoints);
        const output = relative(source, path).replace(/\.module\.scss$/u, ".ts");
        writeGenerated(join(styles, output),
            'import type { StyleClass } from "@kumi/core";\n' +
            "export default " + JSON.stringify(classes, null, 2) + " satisfies Record<string, StyleClass>;\n");
    }
}

function prepareProject(workspace, pack) {
    prepareStyles(workspace);
    if (!existsSync(join(workspace, "build", "types", "wow-api.d.ts"))) pack(["wow-api"]);
    if (existsSync(join(workspace, "src", "app", "routes"))) pack(["routes"]);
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
    await readLazyModules(workspace, "");
    prepareProject(workspace, pack);
    run(process.execPath, ["--v8-pool-size=1", projectTool(workspace, "typescript", "tsc"), "-p", "tsconfig.json"]);
    if (!values["types-only"]) {
        run(process.execPath, ["--v8-pool-size=1", projectTool(workspace, "eslint", "eslint"), "src"]);
    }
}

function addonToc(workspace) {
    const files = readdirSync(workspace, { withFileTypes: true }).filter(entry => entry.isFile() && entry.name.endsWith(".toc"));
    if (files.length !== 1) throw new Error("Keep one addon's .toc file in the project root");
    const name = basename(files[0].name, ".toc");
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,62}$/u.test(name)) throw new Error("Use an addon TOC name such as MyAddon.toc");
    return { name, source: join(workspace, files[0].name) };
}

export async function buildAddon(workspace, args, pack) {
    const { values } = parseArgs({ args, options: { target: { type: "string" }, toc: { type: "string" } } });
    const target = values.target ?? "retail";
    if (target !== "retail" && target !== "forever") throw new Error("Expected --target retail or --target forever");
    if (values.toc !== undefined && (!/^[1-9][0-9]*$/u.test(values.toc) || !Number.isSafeInteger(Number(values.toc)))) {
        throw new Error("Expected a positive interface number after --toc");
    }
    const interfaceVersion = values.toc ?? (target === "forever" ? "16001" : undefined);
    const { name, source } = addonToc(workspace);
    const toc = readFileSync(source, "utf8");
    const header = /^## Interface:[^\r\n]*/mu;
    if (!header.test(toc)) throw new Error("The TOC is missing its Interface header");
    const lazy = await readLazyModules(workspace, name);

    prepareProject(workspace, pack);
    if (lazy.length !== 0) {
        const selected = interfaceVersion ?? header.exec(toc)[0].slice("## Interface:".length).trim();
        const stagedToc = interfaceVersion === undefined ? toc : toc.replace(header, "## Interface: " + interfaceVersion);
        return buildLazyAddons(workspace, name, stagedToc, selected, lazy, pack);
    }
    const output = join("build", "addons", name);
    const addon = join(workspace, output);
    mkdirSync(addon, { recursive: true });
    pack(["compile", "src/app/main.ts", "--tsconfig", "tsconfig.json", "--addon-entry",
        "--addon-assets-dir", output, "--compile-output", join(output, name + ".lua")]);
    const assets = join(workspace, "Assets");
    if (existsSync(assets)) cpSync(assets, join(addon, "Assets"), { recursive: true });
    const outputToc = join(addon, name + ".toc");
    if (interfaceVersion === undefined) copyFileSync(source, outputToc);
    else writeGenerated(outputToc, toc.replace(header, "## Interface: " + interfaceVersion));
    await cleanLazyOutputs(workspace, name);
    console.log("Addon available at " + output);
}
