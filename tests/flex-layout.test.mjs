import assert from "node:assert/strict";
import { test } from "node:test";
import { solveFlex } from "../src/flex-layout.ts";

const node = (style, children) => ({ style, children });
const rect = (x, y, width, height) => ({ x, y, width, height });
const childRects = layout => layout.children.map(child => child.rect);

test("uses padding, gap and CSS min/max redistribution on a row", () => {
    const layout = solveFlex(node({ width: 220, height: 80, padding: 10, gap: 10, alignItems: "center" }, [
        node({ flexBasis: 60, flexGrow: 1, maxWidth: 70, height: 10 }),
        node({ width: 60, flexGrow: 1, height: 22 }),
    ]));
    assert.deepEqual(layout.rect, rect(0, 0, 220, 80));
    assert.deepEqual(childRects(layout), [rect(10, 35, 70, 10), rect(90, 29, 120, 22)]);
});

test("shrinks by weighted inner basis and freezes a minimum before redistributing", () => {
    const tree = node({ height: 12, gap: 5 }, [
        node({ width: 80, padding: [0, 10], minWidth: 60 }),
        node({ width: 40 }),
    ]);
    assert.deepEqual(childRects(solveFlex(tree, { width: 85 })), [rect(0, 0, 60, 12), rect(65, 0, 20, 12)]);
    assert.deepEqual(childRects(solveFlex(tree, { width: 105 })), [rect(0, 0, 68, 12), rect(73, 0, 32, 12)]);
});

test("keeps partial flex growth available to alignment", () => {
    const styles = { width: 100, height: 20, justifyContent: "flex-end" };
    const result = solveFlex(node(styles, [node({ width: 20, flexGrow: 0.5 })]));
    assert.deepEqual(childRects(result), [rect(40, 0, 60, 20)]);
});

test("applies each main-axis alignment and preserves declaration order", () => {
    const children = [
        node({ width: 20, height: 10, margin: [0, 2, 0, 3] }),
        node({ width: 10, height: 10 }),
    ];
    for (const [justifyContent, first, second] of [
        ["flex-start", 8, 38],
        ["center", 38, 68],
        ["flex-end", 68, 98],
        ["space-between", 8, 98],
    ]) {
        const layout = solveFlex(node({ width: 113, height: 20, padding: 5, gap: 8, justifyContent }, children));
        assert.deepEqual(childRects(layout), [rect(first, 5, 20, 10), rect(second, 5, 10, 10)]);
    }

    const self = node({ width: 20, flexShrink: 0 });
    assert.deepEqual(childRects(solveFlex(node({ width: 15, justifyContent: "space-between" }, [self, self]))),
        [rect(0, 0, 20, 0), rect(20, 0, 20, 0)]);
    assert.deepEqual(childRects(solveFlex(node({ width: 30, justifyContent: "space-between" }, [self]))),
        [rect(0, 0, 20, 0)]);
});

test("resolves column auto height, stretch, all cross alignments and align-self", () => {
    const layout = solveFlex(node({
        width: 100, height: "auto", flexDirection: "column", alignItems: "flex-start", padding: [3, 8, 5], gap: 4,
    }, [
        node({ width: 20, height: 10 }),
        node({ width: 20, height: 16, alignSelf: "center" }),
        node({ width: 20, height: 12, alignSelf: "flex-end", margin: [0, 4, 2, 0] }),
        node({ height: 18, maxWidth: 50, alignSelf: "stretch" }),
        node({ width: 14, height: 8, alignSelf: "stretch" }),
    ]));
    assert.deepEqual(layout.rect, rect(0, 0, 100, 90));
    assert.deepEqual(childRects(layout), [
        rect(8, 3, 20, 10), rect(40, 17, 20, 16), rect(68, 37, 20, 12), rect(8, 55, 50, 18), rect(8, 77, 14, 8),
    ]);
});

test("uses constrained content width for height and keeps nested offsets parent-local", () => {
    const widths = [];
    const body = {
        style: { width: "auto", height: "auto" },
        measure(width) {
            widths.push(width);
            return { width: 96, height: width !== undefined && width < 96 ? 24 : 12 };
        },
    };
    const layout = solveFlex(node({ width: 140, padding: 10, gap: 8 }, [
        node({ width: 48, height: 10, flexShrink: 0 }),
        node({ flexDirection: "column", padding: [3, 4], gap: 2 }, [
            body,
            node({ width: 16, height: 8 }),
        ]),
    ]));
    assert.deepEqual(widths, [undefined, 56]);
    assert.deepEqual(layout.rect, rect(0, 0, 140, 60));
    assert.deepEqual(childRects(layout), [rect(10, 10, 48, 10), rect(66, 10, 64, 40)]);
    assert.deepEqual(childRects(layout.children[1]), [rect(4, 3, 56, 24), rect(4, 29, 16, 8)]);
});

test("treats assigned outer dimensions as definite and gives fullWidth the inner span", () => {
    const layout = solveFlex(node({ flexDirection: "column", padding: 5 }, [
        { style: { width: 8, height: 10, margin: [0, 3], alignSelf: "flex-end" }, fullWidth: true },
    ]), { width: 80, height: 40 });
    assert.deepEqual(layout.rect, rect(0, 0, 80, 40));
    assert.deepEqual(childRects(layout), [rect(8, 5, 64, 10)]);
});

test("preserves explicit zero, signed margins and minimum precedence", () => {
    const layout = solveFlex(node({ width: 40, height: 5 }, [
        node({ width: 0, padding: 0, height: 0, margin: [0, -2] }),
        node({ width: 5, minWidth: 12, maxWidth: 4 }),
    ]));
    assert.deepEqual(childRects(layout), [rect(-2, 0, 0, 0), rect(-4, 0, 12, 5)]);
});

test("sizes empty auto containers and excludes content measurement for definite leaves", () => {
    assert.deepEqual(solveFlex(node({ padding: [2, 3], gap: 6 }, [])), { rect: rect(0, 0, 6, 4), children: [] });
    const fixed = {
        style: { width: 20, height: 30 },
        measure() { assert.fail("definite leaf had no intrinsic measurement dependency"); },
    };
    assert.deepEqual(solveFlex(fixed), { rect: rect(0, 0, 20, 30), children: [] });
});
