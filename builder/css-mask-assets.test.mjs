import { strict as assert } from "node:assert";
import test from "node:test";
import { prepareCssMaskImages } from "./css-mask-assets.mjs";
import { compileCssDeclarations } from "./css-v1.mjs";

function mask(value) {
    return compileCssDeclarations([{ prop: "mask-image", value }]);
}

test("packages one TGA for identical gradient masks and preserves their orientation and alpha", () => {
    const styles = {
        right: mask("linear-gradient(to right, transparent, black 43%)"),
        same: mask("linear-gradient(90deg, transparent, black 43%)"),
        bottom: mask("linear-gradient(transparent, black)"),
        file: mask('url("./Assets/Fade.tga")'),
    };
    const assets = new Map();
    prepareCssMaskImages(styles, "Sample", assets);
    const root = "Interface/AddOns/Sample/";
    assert.deepEqual(styles.right, styles.same);
    assert.equal(styles.file.maskImage.path, root + "Assets/Fade.tga");
    assert.equal(assets.size, 2);
    const right = assets.get(styles.right.maskImage.path.slice(root.length));
    const bottom = assets.get(styles.bottom.maskImage.path.slice(root.length));
    assert.equal(right.readUInt16LE(12), 256);
    assert.equal(bottom.readUInt16LE(14), 256);
    assert.equal(right[21], 0);
    assert.equal(right[21 + 128 * 4], 255);
    assert.equal(bottom[21], 0);
    assert.equal(bottom[21 + 255 * 16], 255);
});
