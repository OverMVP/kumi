import { strict as assert } from "node:assert";
import test from "node:test";
import { prepareCssImages } from "./css-mask-assets.mjs";
import { compileCssDeclarations } from "./css-v1.mjs";

function mask(value) {
    return compileCssDeclarations([{ prop: "mask-image", value }]);
}

test("packs diagonal, radial and stepped paint, sharing antialiased clips between modules", () => {
    const paint = value => compileCssDeclarations([{ prop: "background-image", value }]);
    const clip = value => compileCssDeclarations([{ prop: "clip-path", value }]);
    const styles = {
        circle: clip("circle(50%)"),
        corner: clip("polygon(0 0, 100% 0, 0 100%)"),
        fade: mask("radial-gradient(circle at 50% 50%, black 10%, transparent 85%)"),
        hot: { stateStyles: [{ paint: paint("linear-gradient(to bottom right, #ff0000, #00ff00 50%, #0000ff)") }] },
        split: paint("linear-gradient(to right, black 50%, white 50%)"),
    };
    const assets = new Map();
    prepareCssImages(styles, "Demo", assets);
    prepareCssImages({ duplicate: clip("circle(50%)") }, "Demo", assets);
    assert.equal(assets.size, 5);
    function pixel(style, x, y) {
        const { path } = style.maskImage ?? style.backgroundImage;
        const bytes = assets.get(path.slice("Interface/AddOns/Demo/".length));
        const start = 18 + 4 * (y * bytes.readUInt16LE(12) + x);
        return [...bytes.subarray(start, start + 4)];
    }
    assert.equal(pixel(styles.circle, 0, 0)[3], 0);
    assert.equal(pixel(styles.circle, 127, 127)[3], 255);
    const edge = pixel(styles.corner, 127, 128)[3];
    assert.ok(edge > 0 && edge < 255);
    assert.equal(pixel(styles.fade, 128, 128)[3], 255);
    assert.equal(pixel(styles.fade, 0, 0)[3], 0);
    const hot = styles.hot.stateStyles[0].paint;
    assert.deepEqual(pixel(hot, 0, 0), [0, 0, 255, 255]);
    assert.deepEqual(pixel(hot, 255, 0), [0, 255, 0, 255]);
    assert.deepEqual(pixel(hot, 255, 255), [255, 0, 0, 255]);
    assert.deepEqual(pixel(styles.split, 127, 0), [0, 0, 0, 255]);
    assert.deepEqual(pixel(styles.split, 128, 0), [255, 255, 255, 255]);
    assert.throws(() => clip("polygon(0 0, 0 10%)"));
    assert.throws(() => paint("linear-gradient(45deg, var(--ink, #000000), transparent)"));
});

test("packages one TGA for identical gradient masks and preserves their orientation and alpha", () => {
    const styles = {
        right: mask("linear-gradient(to right, transparent, black 43%)"),
        same: mask("linear-gradient(90deg, transparent, black 43%)"),
        bottom: mask("linear-gradient(transparent, black)"),
        file: mask('url("./Assets/Fade.tga")'),
    };
    const assets = new Map();
    prepareCssImages(styles, "Sample", assets);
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
