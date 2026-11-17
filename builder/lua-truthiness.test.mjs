import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lintLuaTruthiness } from "./lua-truthiness.mjs";

const ts = createRequire(import.meta.url)("typescript");
const normalize = file => resolve(file).replaceAll("\\", "/");
const path = normalize(fileURLToPath(new URL("./lua-truthiness-fixture.ts", import.meta.url)));

function diagnostics(input) {
    const options = { strict: true, target: ts.ScriptTarget.ES2020, types: [] };
    const host = ts.createCompilerHost(options);
    const { readFile } = host;
    host.readFile = file => normalize(file) === path ? input : readFile(file);
    const program = ts.createProgram([path], options, host);
    assert.deepEqual(ts.getPreEmitDiagnostics(program), []);
    const source = program.getSourceFile(path);
    const findings = [];
    lintLuaTruthiness(ts, source, program.getTypeChecker(), (node, message, details) => {
        assert.match(message, /explicit comparison suited to the value type/);
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        findings.push({
            line: line + 1, column: character + 1, expression: node.getText(source), ...details,
        });
    });
    return findings.sort((a, b) => a.line - b.line || a.column - b.column);
}

test("reports only operands used for truth testing, at the source expression", () => {
    const input = [
        "declare const n: number, s: string, bool: boolean, maybe: number | undefined;",
        "if (n) {}",
        "while ((s)) break;",
        "do {} while (n);",
        "for (; s; ) break;",
        "const decision = n ? 'yes' : 'no';",
        "const inverted = !s;",
        "const fallback = n || s;",
        "const value = bool && s;",
        "if (bool && s) {}",
        "if (n || s) {}",
        "if ((n || s) && bool) {}",
        "const initial = maybe ?? 0;",
        "if (maybe ?? 0) {}",
        "const nested = bool && (n || s);",
        "const negated = !(bool || s);",
        "for (;;) break;",
    ].join("\n");
    assert.deepEqual(diagnostics(input).map(({ line, column, expression, context }) => [line, column, expression, context]), [
        [2, 5, "n", "if condition"],
        [3, 9, "s", "while condition"],
        [4, 14, "n", "do-while condition"],
        [5, 8, "s", "for condition"],
        [6, 18, "n", "ternary condition"],
        [7, 19, "s", "! operand"],
        [8, 18, "n", "|| left operand"],
        [10, 13, "s", "&& right operand"],
        [11, 5, "n", "|| left operand"],
        [11, 10, "s", "|| right operand"],
        [12, 6, "n", "|| left operand"],
        [12, 11, "s", "|| right operand"],
        [14, 5, "maybe ?? 0", "if condition"],
        [15, 25, "n", "|| left operand"],
        [16, 27, "s", "|| right operand"],
    ]);
});

test("uses narrowed types, nullable unions, literal members and constraints", () => {
    const input = [
        "type Branded = number & { readonly color: unique symbol };",
        "type T = string;",
        "declare let maybe: number | string | undefined;",
        "declare const zero: 0, code: '', brand: Branded;",
        "if (maybe) {}",
        "if (typeof maybe === 'string' && maybe) {}",
        "if (zero || code) {}",
        "if (brand) {}",
        "function boxed<T extends string | null>(value: T) { if (value) {} }",
        "function pair<T extends number | string>(value: T) { if (value) {} }",
        "function unconstrained<T>(value: T) { if (value) {} }",
        "function shadow<T extends boolean>(value: T) { if (value) {} }",
    ].join("\n");
    assert.deepEqual(diagnostics(input).map(({ line, expression, category, narrowedType }) => [line, expression, category, narrowedType]), [
        [5, "maybe", "number|string", "string | number | undefined"],
        [6, "maybe", "string", "string"],
        [7, "zero", "number", "0"],
        [7, "code", "string", "\"\""],
        [8, "brand", "number", "Branded"],
        [9, "value", "string", "T"],
        [10, "value", "number|string", "T"],
    ]);
});

test("leaves boolean, object, unknown, any, and type-only syntax alone", () => {
    const input = [
        "type Choose<T> = T extends string ? number : boolean;",
        "type Secret<T> = { readonly opaque: T };",
        "declare function isSecret(value: unknown): boolean;",
        "declare const u: unknown, a: any, object: { some: number } | null;",
        "declare let mixed: boolean | string;",
        "declare const opaque: Secret<number> | undefined;",
        "if (object && !isSecret(object.some)) {}",
        "if (u || a) {}",
        "if (opaque) {}",
        "if (typeof mixed === 'boolean') { if (mixed) {} }",
        "declare const value: number;",
        "function shadow(value: boolean) { if (!value) {} }",
        "const payload = object?.some ?? 0;",
    ].join("\n");
    assert.deepEqual(diagnostics(input), []);
});
