import { createLayoutSolver, solveLayout, type FlexLayout, type FlexNode } from "../../src/flex-layout";
import { ownedArray } from "../../src/owned-collections";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function collectgarbage(this: void, action: "collect" | "stop" | "restart" | "count"): number;

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

function compare(actual: FlexLayout, expected: FlexLayout) {
    const a = actual.rect;
    const b = expected.rect;
    check(a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height,
        "Reused geometry must match a fresh solve");
    check(actual.children.length === expected.children.length, "A shorter tree drops previous children");
    for (let i = 0; i < expected.children.length; i++) compare(actual.children[i], expected.children[i]);
}

const solve = createLayoutSolver();
const cells = ownedArray<FlexNode>();
for (let i = 0; i < 40; i++) cells.push({ style: { width: 200, height: 20 } });
const column: FlexNode = { style: { flexDirection: "column", width: 240, height: 800 }, children: cells };
const wrapped: FlexNode = {
    style: { width: 80, flexWrap: "wrap", gap: 2, padding: [1, 2, 3, 4] },
    children: [
        { style: { width: "90%", height: 10, maxWidth: "95%" } },
        { style: { width: 50, height: 20, minWidth: "50%" } },
        { style: { position: "absolute", right: 2, bottom: 1, width: 8, height: 6 } },
    ],
};
const block: FlexNode = {
    style: { display: "block", width: 60 },
    children: [
        { style: { display: "inline", width: 35, height: 10 } },
        { style: { display: "inline-block", width: 40, height: 12 } },
        { style: { margin: 4, height: 9 } },
    ],
};
const grid: FlexNode = {
    style: { display: "grid", width: 110, gridTemplateColumns: [{ kind: "auto" }, { kind: "fraction", factor: 1 }] },
    children: [block, wrapped],
};
const leaf: FlexNode = { style: {}, measure: () => ({ width: 31, height: 18 }) };
const original = solveLayout(column);
for (const node of ownedArray([column, grid, wrapped, block, leaf, column, wrapped, grid, column])) {
    compare(solve(node), solveLayout(node));
}
check(original.children[39].rect.y === 780, "Public layout results stay independent");
const nested = solve({
    style: {},
    measure: () => {
        const inner = solve(column);
        return { width: inner.children[0].rect.width, height: 10 };
    },
});
check(nested.rect.width === 200 && nested.rect.height === 10, "A nested solve cannot overwrite its caller");

solve(column);
collectgarbage("collect");
collectgarbage("stop");
const before = collectgarbage("count");
for (let i = 0; i < 20; i++) solve(column);
const allocated = collectgarbage("count") - before;
collectgarbage("restart");
check(allocated < 20 * 4, "A warm 40-row column should use under 4 KiB per solve");

const icons = ownedArray<FlexNode>();
for (let i = 0; i < 40; i++) icons.push({ style: { height: 16 } });
const rows: FlexNode = {
    style: { display: "grid", width: 160, gridTemplateColumns: [{ kind: "fixed", size: 40 }, { kind: "fraction", factor: 1 }] },
    children: icons,
};
solve(rows);
collectgarbage("collect");
collectgarbage("stop");
const start = collectgarbage("count");
for (let i = 0; i < 20; i++) solve(rows);
const warm = collectgarbage("count") - start;
collectgarbage("restart");
check(warm < 20 * 4, "Warm grid must reuse cells and track records: " + String(warm / 20) + " KiB");
print("40-cell warm grid, KiB per solve: " + String(warm / 20));
icons[0].style.gridRow = 2;
icons[1].style.gridColumnStart = 2;
icons[1].style.gridRowStart = 1;
compare(solve(rows), solveLayout(rows));
icons.length = 5;
icons[0].style.gridRow = 1;
compare(solve(rows), solveLayout(rows));
