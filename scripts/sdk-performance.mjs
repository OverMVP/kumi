import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileFixture, runLuaTests } from "./lua-tests.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const readme = readFileSync(join(root, "README.md"), "utf8").replaceAll("\r\n", "\n");
for (const example of ["archive", "backpack"]) {
    const source = readFileSync(join(root, "examples", example + ".ts"), "utf8").replaceAll("\r\n", "\n").trim();
    assert.ok(readme.includes(source), "Update the README example for " + example);
}
const tests = join(root, "tests");
const output = join(root, "build", "native-tests");
const suite = [
    "compiler-performance", "event-dispatcher", "native-hooks", "status-bar-motion", "keyed-map-runtime",
    "layout-workspace", "sdk-performance", "bag-containers", "saved-variables", "native-window-skin", "animation",
    "css-motion-bench", "style-states", "native-style-states", "color-transition", "css-surfaces", "css-text", "css-tokens", "css-layout",
];
const status = await runLuaTests(["--require-lua", ...suite.map(name => join(tests, "lua", name + ".ts")),
    join(tests, "lua", "native-leaves.tsx"), join(tests, "lua", "hud-parts.tsx"),
    join(tests, "lua", "jsx-rows.tsx"), join(tests, "lua", "jsx-bindings.tsx"), join(tests, "lua", "hud-health.tsx"),
    join(tests, "lua", "jsx-mounted.tsx"), join(tests, "lua", "compiler-hot.tsx"),
    join(tests, "lua", "preparation-queue.ts"), join(tests, "lua", "aura-profile.ts")]);
if (status !== 0) process.exitCode = status;
else {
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
