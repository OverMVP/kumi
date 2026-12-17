import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { captureModule, moduleKeys, replayModule } from "./module-ir.mjs";
import { shakeIR } from "./shake-ir.mjs";

test("a plugin replays named, namespace and forwarded imports at its own slots", () => {
    const input = ["module\t9", "import\tb1\t5\t61", "import-module\tb2\t7", "re-export\t62\t5\t63",
        "binding\t64\tb3", "number\t5", "end-module"];
    const tape = captureModule(input, 0, { 5: "core", 7: "wow" });
    const output = [];
    assert.equal(replayModule(tape, output, 3, name => ({ core: 2 })[name]), false);
    assert.deepEqual(output, []);
    assert.equal(replayModule(tape, output, 3, name => ({ core: 2, wow: 1 })[name]), true);
    assert.deepEqual(output, ["module\t3", "import\tb1\t2\t61", "import-module\tb2\t1", "re-export\t62\t2\t63",
        "binding\t64\tb3", "number\t5", "end-module"]);
    assert.equal(tape.body[0], input[1]);
});

function keys(value, type, ambient = "string") {
    const files = {
        "/label.ts": "export const title = " + JSON.stringify(value),
        "/types.ts": "export type Width = " + type,
        "/barrel.ts": 'export { title } from "./label"',
        "/panel.ts": 'import { title } from "./barrel"; import type { Width } from "./types"; export function read(x: Width) { return title + x }',
        "/other.ts": "export const id = 1",
        "/globals.d.ts": "declare const addonName: " + ambient,
    };
    const options = { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, noLib: true, types: [] };
    const host = ts.createCompilerHost(options);
    host.getCurrentDirectory = () => "/";
    host.directoryExists = () => true;
    host.fileExists = name => Object.hasOwn(files, name);
    host.getSourceFile = name => host.fileExists(name) && ts.createSourceFile(name, files[name], ts.ScriptTarget.Latest, true) || undefined;
    const program = ts.createProgram(Object.keys(files), options, host);
    assert.deepEqual(program.getSemanticDiagnostics().map(d => d.messageText), []);
    const key = moduleKeys(ts, program, "sdk");
    return Object.fromEntries(Object.keys(files).map(path => [path, key(program.getSourceFile(path))]));
}

test("rebuild through a barrel and type-only imports without invalidating unrelated factories", () => {
    const base = keys("Mana", "number");
    const edited = keys("Health", "number");
    assert.notEqual(edited["/panel.ts"], base["/panel.ts"]);
    assert.notEqual(keys("Mana", "string")["/panel.ts"], base["/panel.ts"]);
    assert.equal(edited["/other.ts"], base["/other.ts"]);
    assert.notEqual(keys("Mana", "number", "number")["/other.ts"], base["/other.ts"]);
});

test("a shared factory serves disjoint host and lazy plugin uses, keeping side effects and closure writes", () => {
    function graph(id, remote) {
        return ["kumi-project-1", "linked-module\tdev\thash", "module\t1", "function\tdead\tb1",
            "block\t1", "return", "string\tdead", "end-module", "linked-module\tshared\thash", "module\t2",
            "import\tb1\t1\tdead", "binding\t-\tb2", "number\t0",
            "function\t61\tb3", "block\t1", "return", "ref\tb2",
            "function\t62\tb4", "block\t1", "assign\tb2", "number\t1",
            "function\t63\tb5", "block\t1", "return", "ref\tb1",
            "binding\t64\tb6", "call\t0", "ref\tb3", "end-module",
            "linked-module\tbarrel\thash", "module\t3", "re-export\t61\t2\t61", "re-export\t62\t2\t62",
            "re-export\t63\t2\t63", "end-module",
            "linked-module\t" + id + "\thash", "module\t4", "import\tb1\t3\t" + remote, "export-binding\t78\tb1",
            "end-module", "entry\t4"];
    }
    const host = graph("host", "61");
    const [main, plugin] = shakeIR([host, graph("plugin", "62")]);
    assert.deepEqual(main.slice(0, -6), plugin.slice(0, -6));
    for (const lines of [main, plugin]) {
        assert.ok(!lines.join("\n").includes("dead"));
        assert.ok(lines.includes("binding\t-\tb6"));
        assert.ok(lines.includes("re-export\t62\t1\t62"));
        assert.ok(lines.includes("re-export\t61\t1\t61"));
        assert.ok(lines.includes("binding\t-\tb2"));
        assert.ok(lines.includes("entry\t3"));
    }
    assert.ok(host.includes("entry\t4"));
});

test("namespace consumers keep dynamic exports and module initialization", () => {
    const lines = ["kumi-project-1", "module\t1", "binding\t61\tb1", "number\t1", "binding\t62\tb2", "number\t2",
        "end-module", "module\t2", "import-module\tb1\t1", "module-init", "block\t1", "return", "ref\tb1",
        "end-module", "entry\t2"];
    assert.deepEqual(shakeIR([lines]), [lines]);
});
