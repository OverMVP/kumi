import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectCache } from "./build-cache.mjs";

test("only reuse an unchanged standard workspace with intact outputs", t => {
    const dir = mkdtempSync(join(tmpdir(), "kumi-cache-test-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const old = process.env.KUMI_BUILD_CACHE;
    process.env.KUMI_BUILD_CACHE = "1";
    t.after(() => {
        if (old === undefined) delete process.env.KUMI_BUILD_CACHE;
        else process.env.KUMI_BUILD_CACHE = old;
    });
    const check = (mode = "dev") => projectCache(dir, { name: "Example", plugins: [] }, mode, "forever", "16001");
    for (const path of ["build/kumi", "build/addons", "src/shared"]) mkdirSync(join(dir, path), { recursive: true });
    const shared = join(dir, "src/shared/text.ts");
    const lua = join(dir, "build/addons/main.lua");
    writeFileSync(shared, "first");
    writeFileSync(lua, "compiled");
    check().save();
    assert.equal(check().hit, true);
    assert.equal(check("release").hit, false);
    const compressed = { name: "Example", plugins: [], textureCompression: ["src/art/*.png"] };
    assert.equal(projectCache(dir, compressed, "dev", "forever", "16001").hit, false);
    writeFileSync(shared, "other");
    assert.equal(check().hit, false);
    writeFileSync(shared, "first");
    writeFileSync(lua, "tampered");
    assert.equal(check().hit, false);
    writeFileSync(lua, "compiled");
    writeFileSync(join(dir, "kumi.config.ts"), "new configuration");
    assert.equal(check().hit, false);
});
