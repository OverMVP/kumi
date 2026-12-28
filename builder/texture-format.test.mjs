import assert from "node:assert/strict";
import test from "node:test";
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
