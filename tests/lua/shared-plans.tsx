import { createElement, fail, ref, type UIElement } from "@kumi/core";
import { batch, batchResult } from "@kumi/state";
import { Pair, Row } from "./fixtures/shared-label";
import { protect } from "../../wow/protect";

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
let sequence = "";
function measure(id: string) { sequence += id; return 18; }
function title(id: string) { sequence += id; return id; }
function Local(props: { value: string }) { return <span value={props.value} />; }
function rows() {
    return <div>
        <Row width={measure("a")}><Pair value={title("b")} /></Row>
        <Row width={measure("c")}><Pair value={title("d")} /></Row>
        <Row width={measure("e")}><Pair value={title("f")} /></Row>
        <Local value="end" />
    </div>;
}
const list = rows();
const label = list.children[1].children[0];
assert(sequence === "abcdef" && label.kind === "text" && label.props.value === "d", "Template ordering");
assert(list.children.length === 4 && list.children[0].children.length === 2
    && list.children[2].props !== list.children[0].props && list.children[3].kind === "text", "Fresh props and normalized fragments");
function checkResult() {
    const reason = "cancel";
    const rejected = batchResult(() => fail(reason));
    const optional = protect(() => false);
    assert(!rejected.ok && rejected.reason === reason && optional.ok && !optional.value, "Lifted result and protected callback");
}
checkResult();
print("Shared component plans, batches and independent instances OK");
