import assert from "node:assert/strict";
import test from "node:test";
import { textureOutput } from "./texture-output.mjs";
import { textureFormat } from "./module-resolution.mjs";

test("only large PNG imports in selected project paths use BLP", () => {
    const header = Buffer.alloc(24);
    header.writeUInt32BE(512, 16);
    header.writeUInt32BE(128, 20);
    const patterns = ["src/art/**/*.png"];
    const path = "src/art/scenes/night.png";
    assert.equal(textureFormat(path, "png", header, patterns), "blp");
    assert.equal(textureFormat(path, "png", header, []), "tga");
    assert.equal(textureFormat("src/icons/night.png", "png", header, patterns), "tga");
    assert.equal(textureFormat("src/art/night.tga", "tga", header, ["**/*"]), "tga");
    header.writeUInt32BE(64, 20);
    assert.equal(textureFormat(path, "png", header, patterns), "tga");
});

test("Forever uses the resolved texture extension on cold and cached builds", () => {
    const files = new Map();
    const cache = {
        restoreTexture: (_, path, format) => files.get(format + ":" + path),
        storeTexture: (_, path, format, dimensions) => files.set(format + ":" + path, dimensions),
    };
    const convert = (path, target, result) => textureOutput({ path, format: "png" }, "assets", cache, target, forever => {
        assert.equal(forever, target === "forever" && path.endsWith(".blp"));
        assert.ok(result, "cached output expected");
        return "512 128 512 128" + (result === "tga" ? " tga" : "");
    });
    convert("mist.tga", "forever", "ordinary");
    assert.equal(convert("mist.blp", "retail", "indexed").output, "mist.blp");
    assert.deepEqual(convert("mist.blp", "forever", "tga"), {
        output: "mist.tga", dimensions: "512\t128\t512\t128", restored: false,
    });
    assert.equal(convert("mist.blp", "forever").output, "mist.tga");
    assert.equal(convert("mist.blp", "retail").output, "mist.blp");
    convert("scene.tga", "forever", "ordinary");
    assert.equal(convert("scene.blp", "forever", "bc3").output, "scene.blp");
    assert.equal(convert("scene.blp", "forever").restored, true);
});
