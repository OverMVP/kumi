import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { lintLuaBuiltinValues } from "./lua-builtin-values.mjs";

const ts = createRequire(import.meta.url)("typescript");
const directory = dirname(fileURLToPath(import.meta.url));
const normalize = file => resolve(file).replaceAll("\\", "/");
const fixturePath = normalize(join(directory, "lua-builtin-values-fixture.ts"));

function diagnostics(text, extra = {}) {
    const options = {
        strict: true,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        types: [],
    };
    const files = new Map([
        [fixturePath, text],
        ...Object.entries(extra).map(([name, source]) => [normalize(join(directory, name)), source]),
    ]);
    const host = ts.createCompilerHost(options);
    const { fileExists, readFile } = host;
    host.fileExists = file => files.has(normalize(file)) || fileExists(file);
    host.readFile = file => files.get(normalize(file)) ?? readFile(file);
    const program = ts.createProgram([fixturePath], options, host);
    assert.deepEqual(ts.getPreEmitDiagnostics(program).map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")), []);
    const source = program.getSourceFile(fixturePath);
    const result = [];
    lintLuaBuiltinValues(ts, source, program.getTypeChecker(), (node, message) => {
        const reference = node.getText(source);
        if (reference === "Boolean" || reference === '"Boolean"') {
            assert.equal(message, "Lua does not support the global Boolean conversion. Use an explicit comparison suited to the value type.");
        } else {
            assert.match(message, /use value => (Number|String)\(value\)/);
        }
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        result.push([line + 1, character + 1, reference]);
    }, program);
    return result;
}

test("reports global constructor values at their source references", () => {
    const fixture = [
        "[1].filter(Boolean);",
        "[1].map(String);",
        '["1"].map(Number);',
        "const alias = Number;",
        "const options = { Boolean };",
        "const qualified = globalThis.Number;",
        'const indexed = globalThis["String"];',
        "const wrapped = (String as StringConstructor)!;",
    ].join("\n");
    assert.deepEqual(diagnostics(fixture), [
        [1, 12, "Boolean"],
        [2, 9, "String"],
        [3, 11, "Number"],
        [4, 15, "Number"],
        [5, 19, "Boolean"],
        [6, 30, "Number"],
        [7, 28, '"String"'],
        [8, 18, "String"],
    ]);
});

test("reports destructured properties only when they resolve to a global builtin", () => {
    const fixture = [
        "export {};",
        "const { Number: convert } = globalThis;",
        "const { String } = globalThis;",
        'const { "Boolean": toBoolean } = globalThis;',
        "const local = { Number(value: string) { return value.length; } };",
        "const { Number } = local;",
    ].join("\n");
    assert.deepEqual(diagnostics(fixture), [
        [2, 9, "Number"],
        [3, 9, "String"],
        [4, 9, '"Boolean"'],
    ]);
});

test("reports calls and construction of the global Boolean builtin at the reference", () => {
    const fixture = [
        "Boolean(true);",
        "globalThis.Boolean(false);",
        'globalThis["Boolean"](0);',
        "(((Boolean)))(true);",
        "(Boolean as BooleanConstructor)(1);",
        "Boolean!(1);",
        "(Boolean satisfies BooleanConstructor)(1);",
        "Boolean?.(0);",
        "globalThis.Boolean?.(false);",
        'globalThis["Boolean"]?.(0);',
        "new Boolean(true);",
        'new (globalThis["Boolean"])(1);',
    ].join("\n");
    assert.deepEqual(diagnostics(fixture), [
        [1, 1, "Boolean"],
        [2, 12, "Boolean"],
        [3, 12, '"Boolean"'],
        [4, 4, "Boolean"],
        [5, 2, "Boolean"],
        [6, 1, "Boolean"],
        [7, 2, "Boolean"],
        [8, 1, "Boolean"],
        [9, 12, "Boolean"],
        [10, 12, '"Boolean"'],
        [11, 5, "Boolean"],
        [12, 17, '"Boolean"'],
    ]);
});

test("allows Number and String calls, static properties, writes, and type positions", () => {
    const fixture = [
        'const converted = [Number("1"), String(1)];',
        "[1].map(value => String(value));",
        '(Number as NumberConstructor)!("1");',
        "(String satisfies StringConstructor)(1);",
        "Number.isFinite(1);",
        "Boolean.prototype.valueOf;",
        'globalThis["Boolean"].prototype;',
        'const checks = { Boolean: Number["isNaN"], Number: Number.isFinite, String: 1 };',
        'const value: String = "one";',
        "type Globals = [typeof Boolean, Number, typeof String];",
        "interface Numeric extends Number {}",
        "declare const replacement: BooleanConstructor;",
        "globalThis.Boolean = replacement;",
        'globalThis["Boolean"] = replacement;',
    ].join("\n");
    assert.deepEqual(diagnostics(fixture), []);
});

test("allows values shadowed by local and imported symbols", () => {
    const fixture = [
        'import { Boolean, String } from "./lua-builtin-values-local";',
        "function local(Boolean: (value: number) => boolean) { return Boolean(1) && [1].filter(Boolean).length > 0; }",
        "Boolean(1);",
        "(Boolean satisfies (value: number) => boolean)?.(1);",
        "{ const Number = (value: string) => value.length; const alias = Number; }",
        "const formatters = { String };",
        "const values = [1].map(String);",
        "const own = { Boolean(value: number) { return value !== 0; } };",
        "[1].filter(own.Boolean);",
        'own["Boolean"]?.(1);',
        "{ const globalThis = own; globalThis.Boolean(0); }",
    ].join("\n");
    const extra = {
        "lua-builtin-values-local.ts": "export function String(value: number) { return value.toFixed(); }\n"
            + "export function Boolean(value: number) { return value !== 0; }",
    };
    assert.deepEqual(diagnostics(fixture, extra), []);
});
