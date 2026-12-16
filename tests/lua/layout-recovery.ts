import { createLayoutSolver, type FlexNode } from "../../src/flex-layout";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

const solve = createLayoutSolver();
const row: FlexNode = {
    style: { display: "flex", flexDirection: "row", height: 20 },
    children: [{ style: { flexGrow: 1 } }, { style: { width: 20 } }],
};
const layout: FlexNode = {
    style: { display: "flex", flexDirection: "column", width: 110 },
    children: [{
        style: { display: "grid", width: "100%", gridTemplateColumns: [{ kind: "fraction", factor: 1 }] },
        children: [row],
    }],
};

function verify(width: number) {
    const root = solve(layout, { width });
    const children = root.children[0].children[0].children;
    if (children[0].rect.width !== width - 20 || children[1].rect.x !== width - 20) error("Incorrect nested flex or grid sizing");
}
verify(110);
const failed = protect(() => solve({ style: {}, measure: () => error("measurement failed") }));
if (failed.ok || !failed.reason.includes("measurement failed")) error("Missing original measure error");
verify(140);
verify(110);
print("Nested flex-grid-flex recovered after measure failure");
