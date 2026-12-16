import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { allocationDiagnostics } from "./allocation-diagnostics.mjs";
import { kumiRules } from "../eslint.mjs";

function fixture(code) {
    const options = { target: ts.ScriptTarget.ES2020, types: [], strict: true };
    const host = ts.createCompilerHost(options);
    const original = host.getSourceFile;
    const source = ts.createSourceFile("fixture.ts", code, options.target, true);
    host.getSourceFile = (name, ...args) => name === "fixture.ts" ? source : original(name, ...args);
    const program = ts.createProgram(["fixture.ts"], options, host);
    return { source, program, issues: allocationDiagnostics(ts, program, source) };
}

test("source lifetime and lifted batches use real SDK symbols", () => {
    const { issues } = fixture(`
        import { createSharedComputed } from "./src/shared-source";
        import { batch as group } from "./state/setup-store-persistence";
        function read(id: number) { return id; }
        /** @noalloc */
        function paint() {
            const id = 1;
            group(() => read(id));
            group(() => []);
            createSharedComputed(read);
        }
        /** @hot */
        function unrelated(createSharedComputed: Function) { createSharedComputed(read); }
    `);
    assert.deepEqual(issues.map(issue => issue.message.split(" ")[0]), ["KUMI-LUA001", "KUMI-LUA007"]);
});

test("hot JSX warns on construction and leaves ordinary setup alone", () => {
    const source = ts.createSourceFile("row.tsx", `const setup = <div />;
        /** @hot */
        function paint() { return <texture src={123} />; }`, ts.ScriptTarget.Latest, true);
    const issues = allocationDiagnostics(ts, {}, source);
    assert.equal(issues.length, 1);
    assert.match(issues[0].message, /KUMI-LUA006/);
});

test("ESLint marks the entire multiline JSX allocation with one-based lines and zero-based columns", () => {
    const source = ts.createSourceFile("row.tsx", `/** @hot */
function paint() {
    return <texture
        src={123}
    />;
}`, ts.ScriptTarget.Latest, true);
    const reports = [];
    const [config] = kumiRules({});
    const rule = config.plugins["kumi-lua"].rules.hot;
    const parserServices = { program: {}, esTreeNodeToTSNodeMap: new Map([[source, source]]) };
    rule.create({ sourceCode: { parserServices }, report: item => reports.push(item) })["Program:exit"](source);
    assert.deepEqual(reports.map(item => item.loc), [{ start: { line: 3, column: 11 }, end: { line: 5, column: 6 } }]);
});

test("allocation annotations distinguish library calls, spreads, closures and packed rest", () => {
    const { source, program, issues } = fixture(`
        declare function sink(...values: number[]): void;
        /** @noalloc */
        function safe(...values: number[]) { if (true) sink(...values); }
        /** @hot */
        const paint = (items: number[]) => items.filter(n => n > 0);
        /** @noalloc */
        function load(...values: number[]) { return { ...values, first: values[0] }; }
        /** @noalloc */
        function write(o: { map(): void }) { o.map(); }
        /** @hot */
        function update(o: object) { return Object.keys(o); }
        function unmarked() { return []; }
    `);
    assert.deepEqual(issues.map(issue => [issue.strict, issue.message.split(" ")[0]]), [
        [false, "KUMI-LUA004"], [false, "KUMI-LUA003"], [true, "KUMI-LUA005"],
        [true, "KUMI-LUA002"], [false, "KUMI-LUA004"],
    ]);
    const [config] = kumiRules({});
    for (const [name, level, count] of [["hot", "warn", 3], ["noalloc", "error", 2]]) {
        assert.equal(config.rules["kumi-lua/" + name], level);
        const reports = [];
        const rule = config.plugins["kumi-lua"].rules[name];
        const parserServices = { program, esTreeNodeToTSNodeMap: new Map([[source, source]]) };
        rule.create({ sourceCode: { parserServices }, report: item => reports.push(item) })["Program:exit"](source);
        assert.equal(reports.length, count);
    }
});

test("inspect nested annotations separately and never charge a callback body to its parent", () => {
    const { issues } = fixture(`
        class Panel {
            /** @hot */
            paint() {
                /** @noalloc */
                function callback() { return []; }
                return callback;
            }
        }
    `);
    assert.deepEqual(issues.map(d => d.strict), [false, true]);
});
