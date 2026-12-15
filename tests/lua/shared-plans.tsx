import { createElement, ref, type UIElement } from "@kumi/core";
import { batch } from "@kumi/state";
import { Pair } from "./fixtures/shared-label";

declare function assert(this: void, value: boolean, reason: string): asserts value;
declare function print(this: void, message: string): void;

function panel(value: string) {
    const visible = ref(true);
    const root: UIElement = <div shown={() => visible.value}><Pair value={value} /><texture src={123} width={14} /></div>;
    return { root, visible };
}
const a = panel("raid1");
const b = panel("raid2");
a.visible.value = false;
assert(a.root.kind === "frame" && a.root.props.shown === a.visible && b.visible.value, "Stable ref without a wrapper");
const first = a.root.children[0];
const second = b.root.children[0];
assert(a.root.children.length === 3 && first.kind === "text" && first.props.value === "raid1"
    && second.kind === "text" && second.props.value === "raid2", "Independent rows and flattened component fragments");
const row = <div><span value="left" /><span value="right" /></div>;
assert(row.children.length === 2 && row.children[0].kind === "text", "Literal child list");
function twice(value: number) { return value * 2; }
function update(value: number) {
    const state = ref(0);
    const step = value;
    const run = batch(() => { state.value += step; return state.value; });
    const check = batch(() => 42);
    const doubled = batch(() => twice(step));
    assert(doubled.ok && doubled.value === value * 2, "Lifted function reference");
    let writes = 0;
    batch(() => { writes++; });
    assert(run.ok && run.value === value && check.ok && check.value === 42 && writes === 1, "Captured inputs and mutable fallback");
}
update(7);
update(18);
print("Shared component plans, batches and independent instances OK");
