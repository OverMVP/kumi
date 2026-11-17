import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { lintLuaLoopClosures } from "./lua-loop-closures.mjs";

const ts = createRequire(import.meta.url)("typescript");

const fixture = `
import type { Protect } from "../src/result";

declare const host: { protect: Protect };
declare const defer: (run: () => unknown) => void;
const callbacks: (() => unknown)[] = [];
const values: readonly number[] = [0, 1];
const other = { map: defer };

function run(fn: () => unknown) { return fn(); }
function forward(_tag: string, fn: () => unknown) { return run(fn); }
function protect(fn: () => unknown) { defer(fn); }

for (let index = 0; index < 2; index++) {
    const snapshot = index;
    callbacks.push(() => snapshot);
    callbacks.push(() => index); // error
    defer(() => ({ index })); // error
    defer((index = 1) => index);
    (() => index)();
    (() => () => index)(); // error
    values.map(() => index);
    other.map(() => index); // error
    protect(() => index); // error
    host.protect(() => index);
    forward("read", () => index);
    defer(() => run(() => index)); // error
    function direct() { return index; }
    direct();
    const alsoDirect = () => index;
    alsoDirect();
    const late = () => index; // error
    defer(() => late());
    function stored() { return index; } // error
    const alias = stored;
    callbacks.push(alias);
    const object = { get value() { return index; } }; // error
    defer(() => { index++; }); // error
    defer(() => { type Index = typeof index; });
}

for (const index of values) defer(() => index);
for (let index of values) defer(() => index);
for (let index = 0; values.length; ) defer(() => index);
for (let index = 0; values.length; ) {
    [index] = [1];
    defer(() => index); // error
}
for (let [index] = values; index < 2; index++) {
    defer(() => index); // error
}

for (let index = 0; (defer(() => index), index++ < 2); ) {} // error
for (let index = 0; index < 2; defer(() => index), index++) {} // error
`;

test("diagnoses Lua 5.1 loop bindings captured by callbacks that can escape", () => {
    const path = fileURLToPath(new URL("./lua-loop-fixture.ts", import.meta.url)).replaceAll("\\", "/");
    const options = {
        strict: true,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        types: [],
    };
    const host = ts.createCompilerHost(options);
    const readFile = host.readFile;
    host.readFile = file => file === path ? fixture : readFile(file);
    const program = ts.createProgram([path], options, host);
    assert.deepEqual(ts.getPreEmitDiagnostics(program), []);

    const source = program.getSourceFile(path);
    const references = [];
    lintLuaLoopClosures(ts, source, program.getTypeChecker(), (reference, message) => {
        assert.equal(reference.getText(source), "index");
        assert.match(message, /Lua 5\.1.*const declared inside the loop/);
        references.push(source.getLineAndCharacterOfPosition(reference.getStart(source)).line + 1);
    });
    const expected = fixture.split("\n").flatMap((line, index) => line.endsWith("// error") ? [index + 1] : []);
    assert.deepEqual(references.sort((a, b) => a - b), expected);
});
