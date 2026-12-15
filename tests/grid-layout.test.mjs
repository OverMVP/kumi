import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { compileLocalStyleModule } from "../builder/style-modules.mjs";
import { parseGridSpan, parseGridTracks } from "../src/grid-tracks.ts";
import { solveLayout } from "../src/flex-layout.ts";

const node = (style, children) => ({ style, children });
const grid = (style, children = []) => node({ display: "grid", ...style }, children);
const fixed = size => ({ kind: "fixed", size });
const fr = (factor, minimum) => ({ kind: "fraction", factor, minimum });
const auto = { kind: "auto" };
const rect = (x, y, width, height) => ({ x, y, width, height });
const childRects = layout => layout.children.map(child => child.rect);

const measured = (width, height, style = {}, minContentWidth) => ({
    style,
    measure: () => ({ width, height }),
    minContentWidth,
});

test("The documented CSS module lays out a heading and two pairs of controls", () => {
    const guide = readFileSync(new URL("../docs/styling.md", import.meta.url), "utf8");
    const css = guide.split("## Grid layout")[1].split("```css")[1].split("```")[0];
    const { formGrid, formHeading } = compileLocalStyleModule(postcss.parse(css), new Map(), new Map());
    const layout = solveLayout(node({
        ...formGrid, width: 360,
        gridTemplateColumns: parseGridTracks(formGrid.gridTemplateColumns),
        gridTemplateRows: parseGridTracks(formGrid.gridTemplateRows),
    }, [measured(100, 18, { gridColumn: parseGridSpan(formHeading.gridColumn) }),
        measured(40, 14), measured(50, 20), measured(42, 14), measured(50, 20)]));
    assert.deepEqual(childRects(layout), [rect(0, 0, 360, 18), rect(0, 36, 140, 14), rect(152, 33, 208, 20),
        rect(0, 78, 140, 14), rect(152, 75, 208, 20)]);
});

test("Grid declarations validate track lists and column spans with the same limits as Lua", () => {
    const compile = css => compileLocalStyleModule(postcss.parse(css), new Map(), new Map()).item;
    for (const [property, parse, values] of [
        ["grid-template-columns", parseGridTracks, ["34px auto 1fr", "repeat(3, 10px minmax(0, .5fr))", "repeat(1024, 1fr)",
            "repeat(513, auto 1fr)", "minmax(10%, 1fr)", "repeat(2, repeat(2, 1fr))", "1fr -2px", "repeat(0, 1fr)"]],
        ["grid-column", parseGridSpan, ["span 2", "span 1024", "span 1025", "span 0", "1 / 3"]],
    ]) {
        for (const value of values) {
            const attempt = () => compile(`.item { ${property}: ${value}; }`);
            if (parse(value) === undefined) assert.throws(attempt, /Invalid value/);
            else assert.doesNotThrow(attempt);
        }
    }
    const item = compile(".item { grid-template-rows: var(--rows, auto 20px); grid-column: var(--span, span 2); }");
    assert.deepEqual(item.styleTokens.map(t => t.kind), ["gridTracks", "gridColumn"]);
});

test("Mixes fixed, auto and fractional columns with an axis-specific gap", () => {
    const layout = solveLayout(grid({
        width: 300, gridTemplateColumns: [fixed(60), auto, fr(1), fr(2)], gap: 2, columnGap: 10,
    }, [
        measured(40, 10), measured(30, 12), measured(20, 14), measured(30, 11),
    ]));
    assert.deepEqual(layout.rect, rect(0, 0, 300, 14));
    assert.deepEqual(childRects(layout), [rect(0, 0, 60, 14), rect(70, 0, 30, 14), rect(110, 0, 60, 14), rect(180, 0, 120, 14)]);
});

test("Freezes an authored fractional minimum and divides remaining shares", () => {
    const layout = solveLayout(grid({ width: 200, gridTemplateColumns: [fr(1, 140), fr(1), fr(2)] }, [
        measured(180, 12, {}, () => assert.fail("explicit minmax floor does not measure the item's minimum")),
        measured(10, 12),
        measured(10, 12),
    ]));
    assert.deepEqual(childRects(layout), [rect(0, 0, 140, 12), rect(140, 0, 20, 12), rect(160, 0, 40, 12)]);
});

test("Uses bare fr automatic minima and honors content-minimum and explicit overrides", () => {
    const style = { width: 100, gridTemplateColumns: [fr(1), fr(1)] };
    const short = measured(10, 12);
    let measures = 0;
    const wrapping = measured(80, 12, {}, () => { measures++; return 20; });
    const unwrapped = measured(80, 12);
    const explicit = measured(80, 12, { minWidth: 0 }, () => assert.fail("explicit minWidth overrides content minimum"));
    const widths = first => childRects(solveLayout(grid(style, [first, short]))).map(box => box.width);
    assert.deepEqual(widths(wrapping), [50, 50]);
    assert.equal(measures, 1);
    assert.deepEqual(widths(unwrapped), [80, 20]);
    assert.deepEqual(widths(explicit), [50, 50]);
});

test("Leaves unused fractional shares and retains minima on overflow", () => {
    const small = measured(0, 10);
    assert.deepEqual(childRects(solveLayout(grid({ width: 100, gridTemplateColumns: [fr(0.25, 30), fr(0.25)] }, [small, small]))),
        [rect(0, 0, 30, 10), rect(30, 0, 17.5, 10)]);
    assert.deepEqual(childRects(solveLayout(grid({ width: 20, gridTemplateColumns: [fr(0, 18), fr(1, 12)] }, [small, small]))),
        [rect(0, 0, 18, 10), rect(18, 0, 12, 10)]);
});

test("Places column spans in sparse row-major order and sizes implicit rows from content", () => {
    const layout = solveLayout(grid({ gridTemplateColumns: [fixed(30), fixed(40), fixed(50)], columnGap: 5, rowGap: 7 }, [
        node({ gridColumn: 2, height: 10 }),
        node({ gridColumn: 2, height: 20 }),
        node({ height: 12 }),
        node({ height: 8 }),
    ]));
    assert.deepEqual(layout.rect, rect(0, 0, 130, 52));
    assert.deepEqual(childRects(layout), [rect(0, 0, 75, 10), rect(0, 17, 75, 20), rect(80, 17, 50, 12), rect(0, 44, 30, 8)]);
});

test("Extends the column template for an oversized span and grows its auto tracks", () => {
    const layout = solveLayout(grid({ gridTemplateColumns: [fixed(20)], gap: 5 }, [
        measured(90, 10, { gridColumn: 3 }), measured(5, 10), measured(5, 10), measured(5, 10),
    ]));
    assert.deepEqual(layout.rect, rect(0, 0, 90, 25));
    assert.deepEqual(childRects(layout), [rect(0, 0, 90, 10), rect(0, 15, 20, 10), rect(25, 15, 30, 10), rect(60, 15, 30, 10)]);
});

test("Grows spanned bare fractional minima without enlarging fixed or authored floors", () => {
    const layout = solveLayout(grid({ width: 85, gridTemplateColumns: [fixed(15), fr(1), fr(2), fr(1, 10)], columnGap: 5 }, [
        measured(115, 8, { gridColumn: 4 }),
        measured(0, 8), measured(0, 8), measured(0, 8), measured(0, 8),
    ]));
    assert.deepEqual(childRects(layout), [
        rect(0, 0, 115, 8), rect(0, 8, 15, 8), rect(20, 8, 25, 8), rect(50, 8, 50, 8), rect(105, 8, 10, 8),
    ]);
});

test("Uses a common fraction in an intrinsic axis, including the preferred span width", () => {
    const layout = solveLayout(grid({ gridTemplateColumns: [fr(1), fr(2)], gap: 5 }, [
        measured(40, 10, { minWidth: 0 }), measured(80, 10, { minWidth: 0 }),
        measured(155, 12, { gridColumn: 2, minWidth: 0 }),
    ]));
    assert.deepEqual(layout.rect, rect(0, 0, 155, 27));
    assert.deepEqual(childRects(layout), [rect(0, 0, 50, 10), rect(55, 0, 100, 10), rect(0, 15, 155, 12)]);
});

test("Solves explicit and implicit rows and aligns items inside their cells", () => {
    const layout = solveLayout(grid({
        gridTemplateColumns: [fixed(40), fixed(50)], gridTemplateRows: [fixed(20), fr(1)],
        gap: 6, rowGap: 5, justifyItems: "end", alignItems: "center",
    }, [
        node({ width: 14, height: 8, margin: [0, 2] }),
        node({ width: 10, height: 20 }),
        node({ width: 15, height: 26 }),
        node({ width: 12, height: 18 }),
        node({ width: 20, height: 10 }),
    ]), { height: 100 });
    assert.deepEqual(layout.rect, rect(0, 0, 96, 100));
    assert.deepEqual(childRects(layout), [
        rect(24, 6, 14, 8), rect(86, 0, 10, 20), rect(25, 42, 15, 26), rect(84, 46, 12, 18), rect(20, 90, 20, 10),
    ]);
});

test("Measures a nested flex leaf against its resolved grid cell before sizing its auto row", () => {
    const widths = [];
    const text = {
        style: { width: "auto", height: "auto" },
        measure(width) {
            widths.push(width);
            return { width: 120, height: width === undefined || width >= 120 ? 11 : 22 };
        },
    };
    const layout = solveLayout(grid({ width: 160, gridTemplateColumns: [fixed(54), fr(1, 0)], gap: 6, padding: 5 }, [
        measured(0, 10),
        node({ flexDirection: "column", padding: 5 }, [text]),
    ]));
    assert.deepEqual(widths, [undefined, 80]);
    assert.deepEqual(layout.rect, rect(0, 0, 160, 42));
    assert.deepEqual(childRects(layout), [rect(5, 5, 54, 32), rect(65, 5, 90, 32)]);
    assert.deepEqual(childRects(layout.children[1]), [rect(5, 5, 80, 22)]);
});

test("Uses one auto column by default and retains authored empty tracks", () => {
    const single = solveLayout(grid({ gap: 4 }, [measured(50, 10), measured(30, 12)]));
    assert.deepEqual(single.rect, rect(0, 0, 50, 26));
    assert.deepEqual(childRects(single), [rect(0, 0, 50, 10), rect(0, 14, 50, 12)]);
    assert.deepEqual(solveLayout(grid({
        gridTemplateColumns: [fixed(20), fixed(14)], gridTemplateRows: [fixed(10), fixed(7)], gap: 4,
    })).rect, rect(0, 0, 38, 21));
});
