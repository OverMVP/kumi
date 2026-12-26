import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import ts from "typescript";
import { storeWriteIssue } from "./store-writes.mjs";

test("Object.assign cannot bypass public field types or extracted read-only refs", () => {
    const file = resolve("test-store-write.ts");
    const options = ts.getParsedCommandLineOfConfigFile(resolve("tsconfig.json"), {}, ts.sys).options;
    const host = ts.createCompilerHost(options);
    const read = host.readFile;
    host.readFile = path => resolve(path) === file ? `
        import { defineStore, readonly, ref, storeToRefs } from "./state/index";
        const useStore = defineStore("test", () => ({ count: readonly(ref(0)), text: ref("") }));
        const store = useStore();
        const refs = storeToRefs(store);
        Object.assign(store, { count: 42 });
        Object.assign(refs.count, { value: 42 });
        Object.assign(store, { text: "ok" });
        Object.assign(refs.text, { value: "ok" });
        Object.assign({ value: 1 }, { value: 2 });
    ` : read(path);
    const program = ts.createProgram([file], options, host);
    const source = program.getSourceFile(file);
    assert.deepEqual(program.getSemanticDiagnostics(source).map(d => d.code), []);
    const issues = source.statements.filter(ts.isExpressionStatement)
        .map(statement => storeWriteIssue(ts, program, statement.expression));
    assert.match(issues[0], /count/);
    assert.match(issues[1], /read-only Kumi ref/);
    assert.deepEqual(issues.slice(2), [undefined, undefined, undefined]);
});
