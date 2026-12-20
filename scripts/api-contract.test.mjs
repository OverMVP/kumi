import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import ts from "typescript";
import { contractDigests } from "./api-contract.mjs";

function snapshot(options, body = "return props;", augmentation = "") {
    const files = new Map([
        [resolve("options.ts"), "export interface Options { " + options + " }"],
        [resolve("button.ts"), [
            'import type { Options } from "./options";',
            'type Props = Options & { label: string };',
            'function Button(props: Props): Props { ' + body + ' }',
            'export const UI = { Button };',
            'export interface Public extends Options { next?: Public }',
            'export function other(n: number) { return n; }',
        ].join("\n")],
        [resolve("consumer.ts"), [
            'import { UI } from "./button";',
            'UI.Button({ label: "Options", draggable: false });',
        ].join("\n")],
    ]);
    if (augmentation) files.set(resolve("extra.ts"), 'import "./options";\n' + augmentation);
    const config = { types: [], strict: true, noLib: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler };
    const host = ts.createCompilerHost(config);
    host.fileExists = name => files.has(resolve(name));
    host.readFile = name => files.get(resolve(name));
    const program = ts.createProgram([...files.keys()], config, host);
    const checker = program.getTypeChecker();
    const digest = contractDigests(program);
    const api = checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(resolve("button.ts"))));
    return {
        entries: Object.fromEntries(api.map(symbol => [symbol.name, digest(symbol)])),
        errors: program.getSemanticDiagnostics(program.getSourceFile(resolve("consumer.ts"))).map(d => d.code),
    };
}

test("a declaration reached through an inferred namespace and a recursive public interface affects both", () => {
    const original = snapshot("draggable?: boolean; inset?: number;");
    assert.deepEqual(original.errors, []);
    assert.deepEqual(Object.keys(original.entries).sort(), ["Public", "UI", "other"]);
    for (const [options, code] of [["draggable?: true; inset?: number;", 2322], ["inset?: number;", 2353]]) {
        const next = snapshot(options);
        assert.deepEqual(next.errors, [code]);
        assert.notEqual(next.entries.UI, original.entries.UI);
        assert.notEqual(next.entries.Public, original.entries.Public);
        assert.equal(next.entries.other, original.entries.other);
    }
    const reordered = snapshot("inset?: number; /* new comment */ draggable?: boolean;", "const alias = props; return alias;");
    assert.deepEqual(reordered, original);
});

test("merged declarations resolve string literals against the file declaring the member", () => {
    const shape = (kind, padding = "") => snapshot("draggable?: boolean;", undefined,
        padding + 'declare module "./options" { interface Options { handle?: "' + kind + '" } }').entries;
    const before = shape("Button");
    assert.deepEqual(shape("Button", "// New imports and comments\n"), before);
    assert.notEqual(shape("Slider").UI, before.UI);
});

test("an exported namespace has the same digest in different checkouts", () => {
    function digestAt(root) {
        const name = resolve(root, "presets.ts");
        const config = { types: [], noLib: true, module: ts.ModuleKind.ESNext };
        const host = ts.createCompilerHost(config);
        host.getCurrentDirectory = () => root;
        host.readFile = file => resolve(file) === name ? "export const alpha = 1;" : undefined;
        const program = ts.createProgram([name], config, host);
        const symbol = program.getTypeChecker().getSymbolAtLocation(program.getSourceFile(name));
        return contractDigests(program)(symbol);
    }
    assert.equal(digestAt(resolve("workspace-a")), digestAt(resolve("workspace-b")));
});
