import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileFixture, runLuaTests } from "./lua-tests.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
// bag-containers and saved-variables execute the standalone backpack and archive examples.
const tests = join(root, "tests");
const output = join(root, "build", "native-tests");
const suite = [
    "compiler-performance", "compiler-emission", "record-spread", "scalar-records", "result-pairs", "event-dispatcher", "native-hooks", "status-bar-motion", "keyed-map-runtime",
    "layout-workspace", "sdk-performance", "bag-containers", "saved-variables", "native-window-skin", "animation",
    "css-motion-bench", "style-states", "native-style-states", "color-transition", "css-surfaces", "css-text", "css-tokens", "css-layout",
];
const status = await runLuaTests(["--require-lua", ...suite.map(name => join(tests, "lua", name + ".ts")),
    join(tests, "lua", "native-leaves.tsx"), join(tests, "lua", "hud-parts.tsx"),
    join(tests, "lua", "jsx-rows.tsx"), join(tests, "lua", "jsx-bindings.tsx"), join(tests, "lua", "hud-health.tsx"),
    join(tests, "lua", "jsx-mounted.tsx"), join(tests, "lua", "nameplate-mounted.tsx"), join(tests, "lua", "compiler-hot.tsx"),
    join(tests, "lua", "preparation-queue.ts"), join(tests, "lua", "aura-profile.ts"),
    join(tests, "lua", "aura-preparation.ts")]);
if (status !== 0) process.exitCode = status;
else {
    const emission = readFileSync(join(output, "compiler-emission.lua"), "utf8");
    assert.equal(emission.match(/local loop_broken = false/g)?.length, 1, "Only mixed exits require a break flag");
    assert.match(emission, /repeat local __op\d+ = .*?\["drivers"\]/);
    assert.doesNotMatch(emission, /\(function\(\) local (?:old|target) = /, "Lift guarded updates and indexed pushes");
    assert.equal(emission.match(/arrays\.push\(__op\d+,/g)?.length, 2, "Both pushes retain the nil check");
    const records = readFileSync(join(output, "record-spread.lua"), "utf8");
    const batches = records.split("\n").filter(line => line.includes('do return {') && line.includes('"GameTooltip"'));
    assert.equal(batches.length, 4);
    assert.equal(batches[0], batches[3], "Spread and explicit fields must emit identical batches");
    const normalizeBinding = line => line.replace(/\bv_\w+\b/g, "preset");
    assert.equal(normalizeBinding(batches[1]), normalizeBinding(batches[2]), "Captured spread must match direct field reads");
    assert.doesNotMatch(records, /copyFields\([^\n]*"GlobalTip"/);
    assert.match(records, /copyFields\(\{\}, v_\w+\)/, "A mutable or effectful spread still copies");
    const scalar = readFileSync(join(output, "scalar-records.lua"), "utf8");
    const bodies = [...scalar.matchAll(/^v_\w+ = function\(v_\w+, v_\w+\)\r?\n([\s\S]*?)^end/gm)];
    assert.ok(bodies.length >= 4);
    assert.equal(normalizeBinding(bodies[0][1]), normalizeBinding(bodies[1][1]), "One computed field reuses the table slot");
    assert.equal(normalizeBinding(bodies[2][1]), normalizeBinding(bodies[3][1]), "Plain records reduce to arithmetic");
    const hot = readFileSync(join(output, "compiler-hot.lua"), "utf8");
    assert.match(hot, /\(arrays\.search\)\(v_\w+, "party2", 2, "name"\)/, "Share stable record searches");
    const membership = hot.slice(hot.lastIndexOf('["jsxWideChildren"]'), hot.lastIndexOf('"membership"'));
    assert.match(membership, /for __op\d+ = 1, #__op\d+ do/, "Keep direct unit membership inline");
    assert.match(hot, /modules\[\d+\]\["jsxWideChildren"\]/);
    assert.match(hot, /modules\[\d+\]\["jsxNativeButton"\]/);
    const handler = hot.slice(hot.lastIndexOf('("UNIT_NAME_UPDATE", function'), hot.indexOf('"Forward direct scalar refs"'));
    assert.match(handler, /do \(v_\w+\)\(v_\w+\) end/, "Reuse the owner callback");
    assert.match(handler, /do \(v_\w+\)\(function\(/, "Keep the per-event payload capture");
    const rows = readFileSync(join(output, "jsx-rows.lua"), "utf8");
    assert.match(rows, /modules\[\d+\]\["jsxNativeLeaf"\]/);
    assert.match(rows, /setField\)?\(\{[^\n]*\}, "nativeDesaturated", /);
    const leaves = readFileSync(join(output, "native-leaves.lua"), "utf8");
    const helper = /local (v_\w+) = modules\[\d+\]\["jsxAuraPart"\]/.exec(leaves)?.[1];
    assert.ok(helper, "Named SDK alias must use the native JSX helper");
    assert.ok(leaves.split("\n").some(line => line.includes("(" + helper + ")") && line.includes('["width"] = 18') &&
        line.includes("}, true)")), "Literal icon must take the static path");
    function compile(name) {
        return compileFixture(join(tests, "performance", name + ".ts"), join(output, name + ".lua"), tests);
    }
    assert.match(compile("forwarding"), /forwarding\.ts:\d+:\d+: warning KUMI-LUA001 @hot/);
    const lua = readFileSync(join(output, "forwarding.lua"), "utf8");
    assert.match(lua, /consumePayload\)?\(\.\.\.\)/);
    assert.doesNotMatch(lua, /local v_\w+ = \{\.\.\.\}/);
    assert.throws(() => compile("packed"), /packed\.ts:\d+:\d+: KUMI-LUA005 @noalloc/);
    console.log("Generated Lua and allocation diagnostics passed.");
}
