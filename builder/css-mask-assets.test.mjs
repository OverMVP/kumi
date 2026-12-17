import { strict as assert } from "node:assert";
import test from "node:test";
import { prepareCssImages } from "./css-mask-assets.mjs";
import { compileCssDeclarations } from "./css-v1.mjs";

function mask(value) {
    return compileCssDeclarations([{ prop: "mask-image", value }]);
}

test("stacks images in reverse CSS order and keeps position separate from UV mirroring", () => {
    const style = compileCssDeclarations([
        { prop: "background-image", value: 'atlas(Gloss), linear-gradient(white, transparent), url("Assets/back.tga")' },
        { prop: "background-position", value: "right 53%" }, { prop: "background-size", value: "cover" },
        { prop: "filter", value: "grayscale(100%)" }, { prop: "-kumi-mirror", value: "x" },
        { prop: "mix-blend-mode", value: "plus-lighter" },
    ]);
    prepareCssImages({ style }, "Demo", new Map(), () => ({ width: 256, height: 128 }));
    assert.equal(style.backgroundDimensions.height, 128);
    assert.equal(style.backgroundLayers[0].gradient.axis, "VERTICAL");
    assert.equal(style.backgroundLayers[1].atlas, "Gloss");
    assert.deepEqual(style.backgroundPosition, [1, 0.53]);
    assert.equal(style.grayscale, true);
    assert.equal(style.blendMode, "ADD");
});

test("slices maintain square lower corners and a hollow shadow, with live outline geometry", () => {
    const compile = entries => compileCssDeclarations(Object.entries(entries).map(([prop, value]) => ({ prop, value })));
    const styles = {
        menu: compile({ "border-radius": "7px 7px 0 0", border: "1px solid #cccccc",
            "box-shadow": "0 4px 10px #000000aa", outline: "2px solid #ffee00" }),
        image: compile({ "border-image": 'url("Assets/edge.tga") 6 stretch' }),
        plate: compile({ outline: "var(--width, 2px) solid #00ff00", "outline-offset": "calc(-1 * var(--width, 2px))" }),
    };
    const assets = new Map();
    prepareCssImages(styles, "Demo", assets);
    function alpha(image, x, y) {
        const bytes = assets.get(image.path.slice("Interface/AddOns/Demo/".length));
        const width = bytes.readUInt16LE(12);
        assert.ok(width > image.slice * 2);
        return bytes[21 + 4 * (width * (y < 0 ? width + y : y) + x)];
    }
    assert.equal(alpha(styles.menu.cornerMask, 0, 0), 0);
    assert.equal(alpha(styles.menu.cornerMask, 0, -1), 255);
    assert.equal(alpha(styles.menu.cornerStroke, 7, 0), 255);
    assert.equal(alpha(styles.menu.cornerStroke, 7, 7), 0);
    assert.equal(alpha(styles.menu.boxShadow.image, 32, 32), 0);
    assert.ok(alpha(styles.menu.boxShadow.image, 32, -19) > 0);
    assert.equal(styles.image.borderImage.path, "Interface/AddOns/Demo/Assets/edge.tga");
    assert.equal(styles.plate.styleTokens.length, 2);
    assert.throws(() => compile({ "box-shadow": "0 x 3px #000000" }));
    assert.throws(() => compile({ "border-image": 'url("../edge.tga") 3 stretch' }));
});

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
