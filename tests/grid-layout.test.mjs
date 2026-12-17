import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { compileLocalStyleModule, readStyleTokens } from "../builder/style-modules.mjs";
import { parseGridPlacement, parseGridSpan, parseGridTracks } from "../src/grid-tracks.ts";
import { solveLayout } from "../src/flex-layout.ts";

const node = (style, children) => ({ style, children });
const grid = (style, children = []) => node({ display: "grid", ...style }, children);
const fixed = size => ({ kind: "fixed", size });
const fr = (factor, minimum) => ({ kind: "fraction", factor, minimum });
const auto = { kind: "auto" };
const rect = (x, y, width, height) => ({ x, y, width, height });
const childRects = layout => layout.children.map(child => child.rect);

test("Repeated fields fill allocated width and container rules keep pixel thresholds local", () => {
    const compile = s => compileLocalStyleModule(postcss.parse(s), new Map(), new Map());
    const { editor, fields } = compile(`
        .editor { container-name: aura; container-type: inline-size; }
        .fields { grid-template-columns: repeat(auto-fit, minmax(60px, 1fr)); }
        @container aura (max-width: 192px) { .fields { gap: 4px; } }
    `);
    assert.equal(editor.containerName, "aura");
    assert.deepEqual(fields.mediaStyles[0].when, { container: "aura", maxPixels: 192 });
    const layout = (tracks, width) => solveLayout(node({ display: "flex", flexDirection: "column", width }, [
        grid({ gridTemplateColumns: tracks, gap: 6 }, [node({ height: 12 }), node({ height: 12 })]),
    ])).children[0];
    const fit = fields.gridTemplateColumnsPlan.tracks;
    assert.deepEqual(childRects(layout(fit, 192)), [rect(0, 0, 93, 12), rect(99, 0, 93, 12)]);
    assert.deepEqual(childRects(layout(fit, 125)), [rect(0, 0, 125, 12), rect(0, 18, 125, 12)]);
    const fill = parseGridTracks("repeat(auto-fill, minmax(60px, 1fr))", true);
    assert.equal(layout(fill, 192).children[0].rect.width, 60);
    assert.throws(() => compile(".fields { grid-template-rows: repeat(auto-fill, minmax(60px, 1fr)); }"));
    assert.throws(() => compile(".fields { grid-template-columns: repeat(auto-fit, minmax(0, 1fr)); }"));
    assert.throws(() => compile("@container aura (height: 99%) { .fields { width: 10px; } }"));
});

test("Folds numeric expressions and solves mixed units against the owning box", () => {
    const { chip, compact, icon, center } = compileLocalStyleModule(postcss.parse(`
        .chip { width: clamp(120px, 40% - 8px, 260px); height: calc(2 * (8px + 4px)); }
        .compact { width: min(450px, calc(100% - var(--padding, 8px) * 2)); height: max(4px, 8px); }
        .icon { position: absolute; inset: 10% 5% 20% calc(10% + 2px); }
        .center { position: absolute; transform: translate(-50%, -50%); top: 50%; left: 50%; }
    `), new Map(), new Map());
    assert.equal(chip.height, 24);
    assert.equal(compact.height, 8);
    assert.deepEqual(compact.styleTokens[0].path, ["width", "b", "b", "a"]);
    assert.equal(solveLayout(node(compact), undefined, { width: 200 }).rect.width, 184);
    for (const [width, expected] of [[200, 120], [500, 192], [800, 260]]) {
        assert.equal(solveLayout(node(chip), undefined, { width }).rect.width, expected);
    }
    const panel = solveLayout(node({ width: 300, height: 100 }, [node(icon)]));
    assert.deepEqual(childRects(panel), [rect(32, 10, 253, 70)]);
    assert.deepEqual(center.autoMargin, [true, true, true, true]);
    assert.equal(center.left, 0);
    assert.equal(center.top, 0);
});

test("Named slots follow their parent's template, including empty cells", () => {
    const compile = s => compileLocalStyleModule(postcss.parse(s), new Map(), new Map());
    const { narrow, wide, bar, icon } = compile(`
      .narrow {display:grid; grid-template-areas: "icon ." "bar bar"; }
      .wide {display:grid; grid-template-areas: "icon bar" "icon ."; }
      .icon {grid-area: icon;}
      .bar {grid-area: bar;}
    `);
    const positions = style => childRects(solveLayout(node({ ...style,
        gridTemplateColumns: [fixed(18), fixed(60)], gridAutoRows: [fixed(20)], gap: 2,
    }, [node(bar), node(icon)])));
    assert.deepEqual(positions(wide), [rect(20, 0, 60, 20), rect(0, 0, 18, 42)]);
    assert.deepEqual(positions(narrow), [rect(0, 22, 80, 20), rect(0, 0, 18, 20)]);
    for (const invalid of ['"a a" "a b"', '"a a" "b"', '"a . a"', '"a b" garbage']) {
        assert.throws(() => compile(".panel {grid-template-areas: " + invalid + ";}"), /Invalid value/);
    }
});

test("Reverse flex wraps in stable order while results stay in source order", () => {
    const { rail, badge } = compileLocalStyleModule(postcss.parse(`
        .rail { display:flex; flex-flow:row-reverse wrap; width:48px; gap:4px; }
        .badge { width:20px; aspect-ratio: 2 / 1; order:-1; }`), new Map(), new Map());
    assert.deepEqual(childRects(solveLayout(node(rail, [
        node({ width: 18, height: 8 }), node(badge), node(badge),
    ]))), [rect(30, 14, 18, 8), rect(28, 0, 20, 10), rect(4, 0, 20, 10)]);
    assert.deepEqual(solveLayout(node({ width: "50%", aspectRatio: 2 }), undefined, { width: 280 }).rect, rect(0,0,140,70));
    assert.deepEqual(solveLayout(node({ height: 20, width: 100, aspectRatio: 2 })).rect, rect(0,0,100,20));
});

test("Prepares reusable templates without leaking sizes between instances", () => {
    const { cards } = compileLocalStyleModule(postcss.parse(`.cards {
        display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: 12px 9px;
        gap: 2px 6px; place-items: center end; align-content: space-between;
    }`), new Map(), new Map());
    const { gridTemplateColumnsPlan, gridAutoRowsPlan } = cards;
    assert.equal(gridTemplateColumnsPlan.source, cards.gridTemplateColumns);
    assert.deepEqual(gridTemplateColumnsPlan.tracks, [fr(1, 0), fr(1, 0)]);
    const style = { ...cards, height: 50, gridTemplateColumns: gridTemplateColumnsPlan.tracks, gridAutoRows: gridAutoRowsPlan.tracks };
    const children = [node({ width: 10, height: 4 }), node({}), node({ width: 10, height: 5 })];
    for (const width of [106, 206, 106]) {
        const w = (width - 6) / 2;
        const layout = solveLayout(grid({ ...style, width }, children));
        assert.deepEqual(childRects(layout)[0], rect(w - 10, 4, 10, 4));
        assert.deepEqual(childRects(layout)[2], rect(w - 10, 43, 10, 5));
    }
});

test("Sizes intrinsic multi-row spans and skips occupied cells", () => {
    const layout = solveLayout(grid({ gridTemplateColumns: [fixed(10), fixed(20)], rowGap: 2 }, [
        node({ gridColumnStart: 2, gridRowStart: 1, gridRow: 2, height: 30 }),
        node({ height: 8 }), node({ height: 12 }), node({ gridColumn: 2, height: 9 }),
    ]));
    assert.deepEqual(childRects(layout), [rect(10, 0, 20, 30), rect(0, 0, 10, 8), rect(0, 14, 10, 12), rect(0, 32, 30, 9)]);
    assert.deepEqual(parseGridPlacement("2 / span 3"), { start: 2, span: 3 });
    assert.deepEqual(parseGridPlacement("span 2 / 4"), { start: 2, span: 2 });
    assert.equal(parseGridPlacement("2 / span 1024"), undefined);
});

test("Flex shorthands preserve the order of overrides and distribute wrapped lines", () => {
    const compile = css => compileLocalStyleModule(postcss.parse(css), new Map(), new Map()).item;
    const style = compile(".item { display: flex; flex-flow: wrap row; gap: 4px 10px; align-content: space-between; }");
    const layout = solveLayout(node({ ...style, width: 60, height: 50 }, [node({ width: 26, height: 8 }), node({ width: 26, height: 12 })]));
    assert.deepEqual(childRects(layout), [rect(0, 0, 26, 8), rect(0, 38, 26, 12)]);
    const child = compile(".item { flex: 1; flex-shrink: 0; place-self: end start; }");
    assert.equal(child.flexGrow, 1);
    assert.equal(child.flexShrink, 0);
    assert.equal(child.flexBasis, "0%");
    assert.equal(child.alignSelf, "end");
    assert.equal(child.justifySelf, "start");
    const fixed = compile(".item { flex-grow: 3; flex: none; }");
    assert.equal(fixed.flexGrow, 0);
    assert.equal(fixed.flexShrink, 0);
    assert.equal(fixed.flexBasis, "auto");
    const grow = compile(".item { flex: 2 0 15px; }");
    assert.equal(grow.flexBasis, 15);
    assert.equal(grow.flexGrow, 2);
    const column = solveLayout(node({ ...style, flexWrap: "nowrap", flexDirection: "column" },
        [node({ height: 5 }), node({ height: 5 })]));
    assert.equal(column.rect.height, 14);
    for (const declaration of ["gap: -1px 2px", "place-items: center broken", "flex: 1 1 1 1", "flex: -1"]) {
        assert.throws(() => compile(".item { " + declaration + "; }"), /Invalid value/);
    }
});

const measured = (width, height, style = {}, minContentWidth) => ({
    style,
    measure: () => ({ width, height }),
    minContentWidth,
});

test("The documented Settings grid aligns controls and stacks them in a narrow page", () => {
    const guide = readFileSync(new URL("../docs/styling.md", import.meta.url), "utf8");
    const css = guide.split("## Grid layout")[1].split("```css")[1].split("```")[0];
    const tokens = readFileSync(new URL("../templates/addon/src/shared/styles/tokens.css", import.meta.url), "utf8");
    const { page, fields } = compileLocalStyleModule(postcss.parse(css), new Map(), readStyleTokens(postcss.parse(tokens)));
    const [stack] = fields.mediaStyles;
    assert.equal(page.containerName, "settings");
    assert.deepEqual(stack.when, { container: "settings", maxPixels: 400 });
    const layout = (style, width) => solveLayout(node({
        ...style, width, gridTemplateColumns: style.gridTemplateColumnsPlan.tracks, gridAutoRows: style.gridAutoRowsPlan.tracks,
    }, [measured(58, 14), measured(228, 28), measured(70, 14), node({ width: 46, height: 22 }),
        measured(98, 14), node({ width: 220, height: 24 })]));
    assert.deepEqual(childRects(layout(fields, 460)), [
        rect(16, 21, 120, 14), rect(148, 14, 296, 28), rect(16, 63, 120, 14),
        rect(148, 59, 46, 22), rect(16, 105, 120, 14), rect(148, 100, 220, 24),
    ]);
    assert.deepEqual(childRects(layout({ ...fields, ...stack.style }, 320)), [
        rect(16, 14, 288, 14), rect(16, 36, 288, 28), rect(16, 72, 288, 14),
        rect(16, 97, 46, 22), rect(16, 130, 288, 14), rect(16, 154, 220, 24),
    ]);
});

test("A heading spans both columns above two pairs of controls", () => {
    const css = `
        .formGrid {
            display: grid;
            grid-template-columns: 140px minmax(0, 1fr);
            grid-template-rows: auto repeat(2, 34px);
            gap: 8px 12px;
            align-items: center;
        }
        .formHeading {
            grid-column: span 2;
        }
    `;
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
        ["grid-column", parseGridPlacement, ["span 2", "span 1024", "span 1025", "span 0", "1 / 3", "3 / 2", "2 / span 4", "1 / 1", "1 / 1026"]],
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
