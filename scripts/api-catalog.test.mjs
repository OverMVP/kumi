import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { groupExports } from "./api-catalog.mjs";

test("the offline reference resolves every public import and keeps import-only examples separate", () => {
    execFileSync(process.execPath, ["scripts/public-api.mjs", "--catalog"]);
    const load = path => JSON.parse(readFileSync(path, "utf8"));
    const { cards } = load("build/reference/api.json");
    const html = readFileSync("build/reference/index.html", "utf8");
    const manifest = load("docs/public-api.json");
    delete manifest["#compiler"];
    const expected = Object.entries(manifest).flatMap(([module, entries]) =>
        Object.keys(entries).map(name => module + ":" + name));
    const actual = cards.flatMap(card => [card.key, ...card.aliases.map(alias => alias.key)]);
    assert.deepEqual(actual.sort(), expected.sort());
    const anchors = [...html.matchAll(/ id="([^"]+)"/g)].map(match => match[1]);
    assert.deepEqual(anchors.sort(), expected);
    for (const [, href] of html.matchAll(/href="([^"#]+)(?:#[^"]+)?"/g)) {
        assert.ok(existsSync(resolve("build/reference", href)), href);
    }
    const lookup = key => cards.find(card => card.key === key || card.aliases.some(alias => alias.key === key));
    assert.equal(lookup("@kumi/core:ref"), lookup("@kumi/state:ref"));
    const props = lookup("kumi/ui:UnitHealthProps");
    assert.ok(props.examples.includes("examples/UnitHealth.tsx"));
    assert.deepEqual(props.scenarios, []);
    const search = lookup("@kumi/search:useSearch");
    assert.ok(search.scenarios.some(item => item.path === "tests/wow-mock/starter-guides.lua"));
    assert.match(lookup("@kumi/validate:Schema").signature, /safeParse/);
    assert.match(lookup("@kumi/animation:presets").signature, /fadeIn: .*FadeOptions/);
});

test("adding a module needs a reference row and removing one cannot leave a stale example", () => {
    const guides = new Map([["@kumi/state", {}]]);
    const state = { module: "@kumi/state", name: "ref", target: {} };
    const core = { ...state, module: "@kumi/core" };
    assert.throws(() => groupExports([state, core], guides), /Missing SDK reference row/);
    guides.set("@kumi/core", {});
    assert.throws(() => groupExports([state], guides), /Obsolete SDK reference row/);
    const another = { ...core, target: {}, name: "other" };
    const groups = groupExports([core, state, another], guides);
    assert.equal(groups.size, 2);
    assert.equal(groups.get(core.target)[0].module, "@kumi/state");
});
