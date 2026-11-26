
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { compile } from "sass";
import { compileCssDeclarations } from "__KUMI_PACKAGE__/builder/css-v1.mjs";
import { compareStyleStates, parseLocalStyleSelector } from "__KUMI_PACKAGE__/builder/style-states.mjs";
import { writeArt } from "./art.mjs";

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
    const rules = new Map();
    const states = new Map();
    css.walkRules(rule => {
        for (const selector of rule.selectors) {
            const { name, when } = parseLocalStyleSelector(selector);
            const key = name + ":" + when.join(":");
            if (!rules.has(key)) rules.set(key, { name, when, declarations: new Map() });
            const { declarations } = rules.get(key);
            for (const node of rule.nodes) {
                if (node.type !== "decl") continue;
                // A later declaration wins and retains its order relative to shorthands.
                declarations.delete(node.prop);
                declarations.set(node.prop, node);
            }
        }
    });
    for (const { name, when, declarations } of rules.values()) {
        const style = compileCssDeclarations([...declarations.values()], { state: when.length !== 0 });
        if (when.length === 0) classes[name] = { className: name, ...style };
        else {
            if (!states.has(name)) states.set(name, []);
            states.get(name).push({ when, paint: style });
        }
    }
    for (const [name, variants] of states) {
        const base = classes[name] ??= { className: name };
        base.stateStyles = variants.sort(compareStyleStates);
    }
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
    writeArt(addon);
    copyFileSync("__ADDON_NAME__.toc", addon + "/__ADDON_NAME__.toc");
    console.log("Addon available at " + addon);
}
