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
];
const status = await runLuaTests(["--require-lua", ...suite.map(name => join(tests, "lua", name + ".ts"))]);
if (status !== 0) process.exitCode = status;
else {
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
