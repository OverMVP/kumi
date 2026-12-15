// Compare exported declarations from the public entry points, never their function bodies.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

const config = ts.getParsedCommandLineOfConfigFile(resolve("tsconfig.json"), {}, ts.sys);
const program = ts.createProgram(config.fileNames, config.options);
const checker = program.getTypeChecker();
const baseline = resolve("docs/public-api.json");
const manifest = {};
const flags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.WriteArrowStyleSignature;
function digest(symbol) {
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const node = target.valueDeclaration ?? target.declarations?.[0];
    const parts = [];
    if (!node) throw new Error("Unresolved declaration " + symbol.name);
    const describe = type => checker.typeToString(type, node, flags);
    if (target.flags & ts.SymbolFlags.Value) parts.push(describe(checker.getTypeOfSymbolAtLocation(target, node)));
    for (const declaration of target.declarations ?? []) {
        if (ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration) || ts.isEnumDeclaration(declaration)) {
            parts.push(declaration.getText().replace(/\s+/g, " "));
        } else if (ts.isClassDeclaration(declaration)) {
            for (const member of declaration.members) {
                if (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Private) continue;
                if (member.name && ts.isPrivateIdentifier(member.name)) continue;
                parts.push(member.getText().slice(0, (member.body ?? member.initializer)?.getStart() - member.getStart() || undefined)
                    .replace(/\s+/g, " ").trim());
                if (member.name) parts.push(describe(checker.getTypeAtLocation(member.name)));
            }
        }
    }
    return createHash("sha256").update(parts.join("\n").replaceAll("\\\\", "/").replaceAll(process.cwd().replaceAll("\\", "/"), "."))
        .digest("hex").slice(0, 20);
}
for (const [name, [entry]] of Object.entries(config.options.paths)) {
    if (!entry.endsWith("/index.ts") || name === "@kumi/ui") continue;
    const file = program.getSourceFile(resolve(entry));
    const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(file));
    const entries = {};
    for (const symbol of exports.sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1)) {
        const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        if (target.getJsDocTags().some(tag => tag.name === "internal")) continue;
        entries[symbol.name] = digest(symbol);
    }
    manifest[name] = entries;
}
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
console.log("Public modules", Object.keys(manifest).length, "exports", Object.values(manifest).reduce((n, m) => n + Object.keys(m).length, 0));
