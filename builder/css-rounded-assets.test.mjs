import { strict as assert } from "node:assert";
import test from "node:test";
import { prepareCssImages } from "./css-mask-assets.mjs";
import { compileCssDeclarations } from "./css-v1.mjs";

const compile = entries => compileCssDeclarations(Object.entries(entries).map(([prop, value]) => ({ prop, value })));
const prefix = "KumiGenerated/Rounded/";

test("ordinary CSS packs one reusable alpha-correct fill and its matching stroke", () => {
    const assets = new Map();
    const left = compile({ "border-radius": "13px", "background-color": "#223344" });
    const right = compile({ "border-radius": "13px", "background-color": "#456789" });
    for (const style of [left, right]) prepareCssImages({ style }, "Fixture", assets);
    assert.deepEqual(left.roundedAssets, { directory: "Interface/AddOns/Fixture/" + prefix, limit: 13, exact: true, outline: true });
    assert.equal(assets.size, 2);
    assert.ok(assets.has(prefix + "Stroke13.tga"));
    const fill = assets.get(prefix + "Fill13.tga");
    const width = fill.readUInt16LE(12);
    assert.equal(width, 32);
    assert.equal(fill.readUInt16LE(14), width);
    assert.equal(fill[16], 32);
    const alpha = (x, y) => fill[18 + (y * width + x) * 4 + 3];
    assert.equal(alpha(0, 0), 0);
    assert.equal(alpha(0, 16), 255);
    assert.equal(alpha(16, 16), 255);
    for (let x = 0; x < width; x++) for (let y = 0; y < width; y++) {
        assert.equal(alpha(x, y), alpha(width - x - 1, y));
        assert.equal(alpha(x, y), alpha(x, width - y - 1));
    }
});

test("one-pixel borders package matching physical fill and stroke variants", () => {
    const assets = new Map();
    const style = compile({ border: "1px solid #cccccc", "border-radius": "9px" });
    prepareCssImages({ style }, "Fixture", assets);
    assert.equal(style.roundedAssets.limit, 18);
    assert.equal(style.roundedAssets.outline, true);
    for (let i = 1; i <= 18; i++) {
        const stroke = assets.get(prefix + "Stroke" + i + ".tga");
        const fill = assets.get(prefix + "Fill" + i + ".tga");
        const width = stroke.readUInt16LE(12);
        assert.equal(width, fill.readUInt16LE(12));
        const alpha = (x, y) => stroke[18 + (y * width + x) * 4 + 3];
        assert.equal(alpha(width / 2, 0), 255);
        assert.equal(alpha(width / 2, 1), 0);
    }
    assert.ok(assets.has(prefix + "Stroke0.tga"));
    assert.equal(assets.size, 37);
});

test("no rounded assets for square shapes, live radius tokens include the supported range", () => {
    const assets = new Map();
    const plain = compile({ "border-radius": "0px", "background-color": "#223344" });
    prepareCssImages({ plain }, "Fixture", assets);
    assert.equal(assets.size, 0);
    const live = compile({ "border-radius": "var(--radius, 8px)" });
    prepareCssImages({ live }, "Fixture", assets);
    assert.equal(live.roundedAssets.limit, 70);
    assert.ok(assets.has(prefix + "Fill1.tga"));
    assert.ok(assets.has(prefix + "Fill70.tga"));
    assert.equal(assets.size, 141);
    assert.ok(assets.has(prefix + "Stroke70.tga"));
});

test("a separate radius class keeps a usable stroke when composed with a base control", () => {
    const assets = new Map();
    const control = compile({ border: "1px solid #324052", "background-color": "#1e2b3b", "border-radius": "8px" });
    prepareCssImages({ control }, "Fixture", assets);
    for (const radius of ["19px", "var(--radius-button, 15px)"]) {
        const action = compile({ height: "49px", "border-radius": radius });
        prepareCssImages({ action }, "Fixture", assets);
        const composed = { ...control, ...action };
        assert.ok(composed.roundedAssets.outline);
        const size = composed.borderRadius;
        assert.ok(assets.has(prefix + "Fill" + size + ".tga"));
        assert.ok(assets.has(prefix + "Stroke" + size + ".tga"));
    }
});
