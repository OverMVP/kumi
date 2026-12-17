import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { searchCompiler } from "../builder/search-index.mjs";
import { createSearchIndex } from "../search/search-index.ts";

const compile = await searchCompiler(ts);
function plan(source) {
    const file = ts.createSourceFile("items.ts", source, ts.ScriptTarget.Latest, true);
    return compile(file.statements[0].expression.arguments);
}

test("literal catalogs and dynamic data produce the same searchable rows", () => {
    const rows = [
        { title: "Buff size", path: "/party-frames", alias: "Размер бафа" },
        { title: "Debuff size", path: "/party-frames", alias: "Размер дебафа" },
        { title: "Debuff size", path: "/raid-frames", alias: "Размер дебафа" },
    ];
    const options = { fields: ["title", "path", "alias"], fuzzy: true };
    const compiled = plan(`index(${JSON.stringify(rows)} as const, ${JSON.stringify(options)})`);
    assert.ok(compiled.postings.length);
    const prepared = createSearchIndex(rows, options, compiled);
    const runtime = createSearchIndex(rows, options);
    for (const q of ["DEBUFF", "raid debufx", "размер дебфа", "debuffSize", "", "party", "absent"]) {
        assert.deepEqual(prepared.query(q), runtime.query(q));
    }
    assert.equal(prepared.query("raid debufx")[0], rows[2]);
    assert.deepEqual(prepared.query("размер дебфа"), rows.slice(1));
});

test("folding rejects data with runtime dependencies", () => {
    for (const rows of ["entries", "[...entries]", "[{ title: label() }]", "[{ ...page }]", "[{ get title() { throw 1 } }]"]) {
        assert.equal(plan('index(' + rows + ', { fields: ["title"] })'), undefined);
    }
    assert.equal(plan('index([{ title: "Hi" }], options)'), undefined);
});

test("filter before truncation, keep ties stable and never clear the input", () => {
    const rows = Array.from({ length: 60 }, (_, id) => ({ id, title: "Speed" }));
    const index = createSearchIndex(rows, { fields: ["title"], limit: 3 });
    const output = [];
    index.queryInto("speed", output, row => row.id >= 55);
    assert.deepEqual(output, rows.slice(55, 58));
    index.queryInto("spped", output);
    assert.equal(output.length, 0);
    assert.throws(() => index.queryInto("speed", rows));
    assert.equal(rows.length, 60);
});
