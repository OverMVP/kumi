import assert from "node:assert/strict";
import { test } from "node:test";
import { solveLayout } from "../src/flex-layout.ts";

const node = (style, children, extra = {}) => ({ style, children, ...extra });
const leaf = (style, width, height) => ({ style, measure: () => ({ width, height }) });
const rect = (x, y, width, height) => ({ x, y, width, height });
const childRects = layout => layout.children.map(child => child.rect);

test("a block stacks its children, stretches them to its content width and grows with them", () => {
    const layout = solveLayout(node({ display: "block", padding: 10 }, [
        node({ height: 20 }),
        node({ width: 50, height: 30 }),
    ]), { width: 200 });
    assert.deepEqual(layout.rect, rect(0, 0, 200, 70));
    assert.deepEqual(childRects(layout), [rect(10, 10, 180, 20), rect(10, 30, 50, 30)]);
});

test("touching sibling margins collapse to the larger one; outer margins stay", () => {
    const layout = solveLayout(node({ display: "block" }, [
        node({ height: 10, margin: [4, 0, 12, 0] }),
        node({ height: 10, margin: [8, 0, 6, 0] }),
    ]), { width: 100 });
    assert.deepEqual(childRects(layout), [rect(0, 4, 100, 10), rect(0, 26, 100, 10)]);
    assert.equal(layout.rect.height, 42);
});

test("a block keeps its children's size: no growing, no shrinking under a fixed height", () => {
    const layout = solveLayout(node({ display: "block", height: 20 }, [
        node({ height: 15, flexGrow: 1 }),
        node({ height: 15 }),
    ]), { width: 100 });
    assert.deepEqual(childRects(layout), [rect(0, 0, 100, 15), rect(0, 15, 100, 15)]);
});

test("a run of inline-level children shares a line and wraps when it is full", () => {
    const layout = solveLayout(node({ display: "block" }, [
        leaf({ display: "inline-block" }, 40, 10),
        leaf({ display: "inline-block" }, 40, 20),
        leaf({ display: "inline-block" }, 40, 10),
        node({ height: 5 }),
        leaf({ display: "inline" }, 30, 12),
    ]), { width: 100 });
    // Line 1: two items (80 of 100), bottoms aligned to the taller one; line 2: the third; then the block; then a new line.
    assert.deepEqual(childRects(layout), [
        rect(0, 10, 40, 10), rect(40, 0, 40, 20), rect(0, 20, 40, 10), rect(0, 30, 100, 5), rect(0, 35, 30, 12),
    ]);
    assert.equal(layout.rect.height, 47);
});

test("a flex row wraps its items into lines and stacks the lines with the row gap", () => {
    const layout = solveLayout(node({ display: "flex", flexWrap: "wrap", gap: 10, rowGap: 4, alignItems: "flex-start" }, [
        node({ width: 60, height: 10 }),
        node({ width: 60, height: 14 }),
        node({ width: 60, height: 10 }),
    ]), { width: 140 });
    assert.deepEqual(childRects(layout), [rect(0, 0, 60, 10), rect(70, 0, 60, 14), rect(0, 18, 60, 10)]);
    assert.equal(layout.rect.height, 28);
});

test("percent sizes resolve against the parent's content box", () => {
    const layout = solveLayout(node({ display: "flex", padding: 10 }, [
        node({ width: "25%", height: 10 }),
        node({ width: "50%", height: "50%" }),
    ]), { width: 220, height: 60 });
    assert.deepEqual(childRects(layout), [rect(10, 10, 50, 10), rect(60, 10, 100, 20)]);
});

test("percent flex bases and size limits use the matching content axis", () => {
    const layout = solveLayout(node({ display: "flex", width: 200, height: 100, padding: 10 }, [
        node({ flexBasis: "50%", maxWidth: "40%", height: "100%", maxHeight: "25%" }),
        node({ width: 10, minWidth: "20%", height: 10, minHeight: "50%" }),
    ]));
    assert.deepEqual(childRects(layout), [rect(10, 10, 72, 20), rect(82, 10, 36, 40)]);
});

test("root dimensions resolve against a supplied containing box", () => {
    const layout = solveLayout(node({ width: "50%", minWidth: "75%", height: "50%", maxHeight: "25%" }),
        undefined, { width: 200, height: 120 });
    assert.deepEqual(layout.rect, rect(0, 0, 150, 30));
});

test("a flex column's automatic minimum respects a percent height cap", () => {
    const layout = solveLayout(node({ display: "flex", flexDirection: "column", width: 100, height: 100 }, [
        node({ width: 40, height: 80, maxHeight: "50%" }),
        node({ width: 40, height: 20 }),
    ]));
    assert.deepEqual(childRects(layout), [rect(0, 0, 40, 50), rect(0, 50, 40, 20)]);
});

test("a percent flex basis falls back to content on an intrinsic main axis", () => {
    const layout = solveLayout(node({ display: "flex", flexDirection: "column", width: 100 }, [
        leaf({ flexBasis: "50%", minHeight: 0 }, 40, 20),
    ]));
    assert.equal(layout.rect.height, 20);
    assert.deepEqual(childRects(layout), [rect(0, 0, 100, 20)]);
});

test("intrinsic widths avoid stretch and respect the available space and pixel limits", () => {
    const wrapping = { ...leaf({ width: "fit-content", padding: [0, 5] }, 160, 12), minContentWidth: () => 30 };
    const layout = solveLayout(node({ display: "block" }, [
        leaf({ width: "fit-content", minWidth: 72, padding: [0, 8] }, 40, 12),
        leaf({ width: "fit-content", maxWidth: 92 }, 150, 12),
        wrapping,
        { ...wrapping, style: { ...wrapping.style, width: "min-content" } },
        { ...wrapping, style: { ...wrapping.style, width: "max-content" } },
        leaf({ width: 76, minWidth: 60, maxWidth: 96 }, 150, 12),
    ]), { width: 110 });
    assert.deepEqual(childRects(layout).map(rect => rect.width), [72, 92, 110, 40, 170, 76]);
});

test("relative position shifts the box and leaves its neighbors where they were", () => {
    const layout = solveLayout(node({ display: "block" }, [
        node({ height: 10, position: "relative", top: 5, left: 3 }),
        node({ height: 10 }),
    ]), { width: 100 });
    assert.deepEqual(childRects(layout), [rect(3, 5, 100, 10), rect(0, 10, 100, 10)]);
});

test("absolute children leave the flow and are placed by their insets in the parent's box", () => {
    const layout = solveLayout(node({ display: "block", padding: 8 }, [
        node({ height: 10 }),
        node({ position: "absolute", top: 2, right: 4, width: 20, height: 6 }),
        node({ position: "absolute", left: 0, right: 0, bottom: 0, height: 3 }),
        node({ position: "absolute" }, undefined, { measure: () => ({ width: 12, height: 5 }) }),
        node({ height: 10 }),
    ]), { width: 100 });
    assert.deepEqual(childRects(layout), [
        rect(8, 8, 84, 10), rect(76, 2, 20, 6), rect(0, 33, 100, 3), rect(8, 8, 12, 5), rect(8, 18, 84, 10),
    ]);
    assert.equal(layout.rect.height, 36);
});

test("a block of text measures its height at the width it is given", () => {
    const text = { style: {}, measure: width => width === undefined || width >= 120 ? { width: 120, height: 12 } : { width, height: 24 } };
    const layout = solveLayout(node({ display: "block" }, [text]), { width: 80 });
    assert.deepEqual(childRects(layout), [rect(0, 0, 80, 24)]);
});

test("grid cells take percent-sized and absolute children like any container", () => {
    const layout = solveLayout(node({ display: "grid", gridTemplateColumns: [{ kind: "fraction", factor: 1 }, { kind: "fraction", factor: 1 }], gap: 10 }, [
        node({ height: 10 }),
        node({ height: 10, width: "50%" }),
        node({ position: "absolute", top: 0, left: 0, width: 5, height: 5 }),
    ]), { width: 110 });
    assert.deepEqual(childRects(layout), [rect(0, 0, 50, 10), rect(60, 0, 25, 10), rect(0, 0, 5, 5)]);
});

test("wrapping text gives way in a 1fr 1fr grid: the columns stay equal", () => {
    const wrapping = width => ({ style: {}, fullWidth: true, minContentWidth: () => 0,
        measure: inner => inner === undefined || inner >= width ? { width, height: 12 } : { width: inner, height: 12 * Math.ceil(width / inner) } });
    const fr = { kind: "fraction", factor: 1 };
    const layout = solveLayout(node({ display: "grid", gridTemplateColumns: [fr, fr], gap: 10 }, [
        node({ display: "block", padding: 6 }, [wrapping(900)]),
        node({ display: "block", padding: 6 }, [wrapping(800)]),
    ]), { width: 410 });
    assert.deepEqual(childRects(layout).map(r => [r.x, r.width]), [[0, 200], [210, 200]]);
    assert.equal(layout.children[0].children[0].rect.width, 188);
});

test("a flex item in a column keeps its height or content as min-height: auto, and the column counts it", () => {
    const column = node({ display: "flex", flexDirection: "column", gap: 8 }, [
        node({ height: 48, flexGrow: 1, flexBasis: 0 }),
        node({ flexGrow: 1, flexBasis: 0 }, [node({ height: 30 })]),
        node({ height: 20, minHeight: 0, flexGrow: 1, flexBasis: 0 }),
        node({ height: 29 }),
    ]);
    const layout = solveLayout(column, { width: 300 });
    assert.deepEqual(childRects(layout), [rect(0, 0, 300, 48), rect(0, 56, 300, 30), rect(0, 94, 300, 0), rect(0, 102, 300, 29)]);
    assert.equal(layout.rect.height, 131);
});
