
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import postcss from "postcss";
import { compile } from "sass";
import { compileLocalStyleModule, readStyleBreakpoints } from "__KUMI_PACKAGE__/builder/style-modules.mjs";
import { writeArt } from "./art.mjs";

const cli = fileURLToPath(import.meta.resolve("__KUMI_PACKAGE__/scripts/kumi-cli.mjs"));
const mode = process.argv[2];
if (mode !== "types" && mode !== "build") throw new Error("Expected types or build");

const { values } = parseArgs({
    args: process.argv.slice(3),
    options: { target: { type: "string" }, toc: { type: "string" } },
});
const target = values.target ?? "retail";
if (target !== "retail" && target !== "forever") throw new Error("Expected --target retail or --target forever");
if (mode !== "build" && (values.target !== undefined || values.toc !== undefined)) {
    throw new Error("--target and --toc are only supported for build");
}
if (values.toc !== undefined && (!/^[1-9][0-9]*$/u.test(values.toc) || !Number.isSafeInteger(Number(values.toc)))) {
    throw new Error("Expected a positive interface number after --toc");
}
const interfaceVersion = values.toc ?? (target === "forever" ? "16001" : undefined);

function pack(...args) {
    const child = spawnSync(process.execPath, ["--v8-pool-size=1", cli, "pack", ...args], {
        stdio: "inherit", windowsHide: true,
    });
    if (child.error) throw child.error;
    if (child.status !== 0) process.exit(child.status ?? 1);
}

function readCss(source) {
    return postcss.parse(compile(source).css, { from: source });
}

const breakpointsSource = join("src", "shared", "styles", "breakpoints.tokens.scss");
const breakpoints = readStyleBreakpoints(readCss(breakpointsSource));
const breakpointValues = Object.fromEntries([...breakpoints].map(([width, name]) => [name, width]));
const breakpointOutput = join("build", "styles", "shared", "styles", "breakpoints.ts");
mkdirSync(dirname(breakpointOutput), { recursive: true });
writeFileSync(breakpointOutput, "export default " + JSON.stringify(breakpointValues) + " as const;\n");

function compileStyleModule(source) {
    const classes = compileLocalStyleModule(readCss(source), breakpoints);
    const name = relative("src", source).replace(/\.module\.scss$/u, ".ts");
    const output = join("build", "styles", name);
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output,
        'import type { StyleClass } from "@kumi/core";\n' +
        "export default " + JSON.stringify(classes, null, 2) + " satisfies Record<string, StyleClass>;\n");
}

for (const entry of readdirSync("src", { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".module.scss")) {
        compileStyleModule(join(entry.parentPath, entry.name));
    }
}
if (!existsSync("build/types/wow-api.d.ts")) pack("wow-api");
pack("routes", "--routes-dir", "src/modules/quick-bar/views");
if (mode === "build") {
    const addon = "build/addons/__ADDON_NAME__";
    mkdirSync(addon, { recursive: true });
    pack("compile", "src/app/main.ts", "--tsconfig", "tsconfig.json", "--addon-entry",
        "--addon-assets-dir", addon, "--compile-output", addon + "/__ADDON_NAME__.lua");
    if (existsSync("Assets")) cpSync("Assets", join(addon, "Assets"), { recursive: true });
    writeArt(addon);
    const sourceToc = "__ADDON_NAME__.toc";
    const outputToc = addon + "/__ADDON_NAME__.toc";
    if (interfaceVersion === undefined) {
        copyFileSync(sourceToc, outputToc);
    } else {
        const toc = readFileSync(sourceToc, "utf8");
        const header = /^## Interface:[^\r\n]*/mu;
        if (!header.test(toc)) throw new Error("The TOC is missing its Interface header");
        writeFileSync(outputToc, toc.replace(header, "## Interface: " + interfaceVersion));
    }
    console.log("Addon available at " + addon);
}
