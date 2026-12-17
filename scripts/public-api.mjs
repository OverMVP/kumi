// Compare exported declarations from the public entry points, never their function bodies.
import "./ensure-sdk-types.mjs";
import { checkSdkBoundaries } from "./sdk-boundaries.mjs";
import { checkCatalog } from "./api-catalog.mjs";
import { contractDigests } from "./api-contract.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

const config = ts.getParsedCommandLineOfConfigFile(resolve("tsconfig.json"), {}, ts.sys);
const program = ts.createProgram(config.fileNames, { ...config.options, noUnusedLocals: true, noUnusedParameters: true });
const checker = program.getTypeChecker();
const baseline = resolve("docs/public-api.json");
const manifest = {};
const symbols = [];
const digest = contractDigests(program);
const compiler = new Set(["defineModule", "jsxList", "jsxMap"]);
const helpers = {};
const starter = JSON.parse(readFileSync(resolve("templates/addon/tsconfig.json"), "utf8")).compilerOptions.paths;
for (const [name, [entry]] of Object.entries(config.options.paths)) {
    if (!entry.endsWith("/index.ts") || name === "@kumi/ui") continue;
    const expected = entry.replace("./", "./node_modules/__KUMI_PACKAGE__/");
    if (starter[name]?.[0] !== expected) throw new Error("Missing or stale starter alias " + name + " -> " + expected);
    const file = program.getSourceFile(resolve(entry));
    const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(file));
    const entries = {};
    for (const symbol of exports.sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1)) {
        const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        if (target.getJsDocTags().some(tag => tag.name === "internal")) {
            if (name !== "@kumi/core" || !compiler.delete(symbol.name)) throw new Error("Unexpected internal export " + name + "." + symbol.name);
            helpers[symbol.name] = digest(symbol);
            continue;
        }
        entries[symbol.name] = digest(symbol);
        symbols.push({ module: name, name: symbol.name, target });
    }
    manifest[name] = entries;
}
if (compiler.size) throw new Error("Missing compiler imports: " + [...compiler].join(", "));
if (starter["@kumi/ui"]?.[0] !== starter["kumi/ui"][0]) throw new Error("The UI compatibility alias must match kumi/ui");
manifest["#compiler"] = helpers;
if (process.argv.includes("--write")) writeFileSync(baseline, JSON.stringify(manifest, null, 2) + "\n");
const saved = JSON.parse(readFileSync(baseline, "utf8"));
for (const name of new Set([...Object.keys(saved), ...Object.keys(manifest)])) {
    const before = saved[name] ?? {}, after = manifest[name] ?? {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (before[key] === after[key]) continue;
        console.error(name, key, key in before ? key in after ? "changed" : "removed" : "added");
        process.exitCode = 1;
    }
}
console.log("Public modules", Object.keys(manifest).length - 1, "exports", Object.values(manifest).reduce((n, m) => n + Object.keys(m).length, 0) - Object.keys(helpers).length);

checkCatalog(program, symbols, process.argv.includes("--catalog"));

const violations = checkSdkBoundaries(program);
if (violations.length) throw new Error(violations.join("\n"));
