
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { compile } from "sass";
import { compileCssDeclarations } from "__KUMI_PACKAGE__/builder/css-v1.mjs";

const cli = fileURLToPath(import.meta.resolve("__KUMI_PACKAGE__/scripts/kumi-cli.mjs"));
const mode = process.argv[2];
if (mode !== "types" && mode !== "build") throw new Error("Expected types or build");

function pack(...args) {
    const child = spawnSync(process.execPath, ["--v8-pool-size=1", cli, "pack", ...args], {
        stdio: "inherit", windowsHide: true,
    });
    if (child.error) throw child.error;
    if (child.status !== 0) process.exit(child.status ?? 1);
}

function styles() {
    const source = "src/bar/bar.scss";
    const classes = {};
    const css = postcss.parse(compile(source).css, { from: source });
    css.walkRules(rule => {
        if (!/^\.[a-z][a-z0-9-]*$/i.test(rule.selector)) throw rule.error("Expected one local class");
        const name = rule.selector.slice(1);
        const declarations = rule.nodes.filter(node => node.type === "decl");
        classes[name] = { className: name, ...compileCssDeclarations(declarations) };
    });
    mkdirSync("build", { recursive: true });
    writeFileSync("build/bar.styles.ts",
        'import type { StyleClass } from "@kumi/core";\n' +
        "export default " + JSON.stringify(classes, null, 2) + " satisfies Record<string, StyleClass>;\n");
}

styles();
if (!existsSync("build/types/wow-api.d.ts")) pack("wow-api");
if (mode === "build") {
    const addon = "build/addons/__ADDON_NAME__";
    mkdirSync(addon, { recursive: true });
    pack("compile", "src/app/main.tsx", "--tsconfig", "tsconfig.json", "--addon-entry",
        "--compile-output", addon + "/__ADDON_NAME__.lua");
    copyFileSync("__ADDON_NAME__.toc", addon + "/__ADDON_NAME__.toc");
    console.log("Addon available at " + addon);
}
