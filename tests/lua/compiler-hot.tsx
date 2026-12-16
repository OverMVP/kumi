import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { createElement, ok, ref, type UIElement } from "@kumi/core";
import { batch, computed } from "@kumi/state";
import { useEvent } from "../../wow/hooks";
import { installAppUi } from "../../wow/app-ui";
import { protect } from "../../wow/protect";
import { Pair, Row } from "./fixtures/shared-label";

declare function assert(this: void, ok: boolean, reason: string): asserts ok;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function measureHot(this: void, run: (this: void) => void): void;
declare function register(this: void, handler: unknown): void;
declare function fireHot(this: void, token: string): void;
declare function sparseLabels(this: void, a: UIElement, b: UIElement): UIElement[];
loadstring(`
function sparseLabels(a, b) return { [2] = a, [5] = b } end
local callback
function register(fn) callback = fn end
function fireHot(token) callback(token) end
function measureHot(run)
    for i=1,100 do run() end
    collectgarbage("collect")
    collectgarbage("stop")
    local initial = collectgarbage("count")
    for i=1,2000 do run() end
    local allocated = collectgarbage("count") - initial
    collectgarbage("restart")
    print("hot membership KiB / 2000", allocated)
    assert(allocated < 4, "unexpected membership allocations")
end
`)();

const runtime = createRuntime(() => () => {}, failure => { throw new Error(failure.reason); }, protect);
const scope = runtime.scope();
installAppUi(runtime, scope, { on: (_owner, _event, handler) => { register(handler); return ok(() => {}); } }, {});
let hits = 0;
const installed = withReactiveScope(scope, () => {
    let events = 0;
    useEvent("UNIT_NAME_UPDATE", token => {
        batch(() => { events++; hits = events; });
        batch(() => { if (token === "raid2") hits += 10; });
    });
    const amount = ref(32);
    const alias = computed(() => amount.value);
    const single: UIElement = <div width={alias} height={computed(() => amount.value)} />;
    assert(single.kind === "frame" && single.props.width === amount && single.props.height === amount, "Forward direct scalar refs");
    const shared = computed(() => amount.value);
    const both: UIElement = <div width={shared} height={shared} />;
    assert(both.kind === "frame" && both.props.width === shared && both.props.height === shared && (shared as unknown) !== amount, "Preserve shared computed");
});
assert(installed.ok, "Install the subscription");
fireHot("raid2");
assert(hits === 11, "Handle payload");
fireHot("raid1");
assert(Number(hits) === 2, "Read current payload and retained owner state");

const roster = ["raid1", "raid2", "raid3", "raid4"];
function member(token: string) { return roster.some(unit => unit === token); }
function checkMember() { assert(member("raid4") && !member("party1"), "membership"); }
measureHot(checkMember);
const members = [{ name: "party1", ready: false }, { name: "party2", ready: true }];
const available = members.find(member => member.ready === false);
assert(available === members[0] && members.findIndex(member => member.name === "party2") === 1, "Search an ordinary field");
assert(!members.some(member => member.name === "raid2") && members.findIndex(member => member.ready === true) === 1, "Search miss and hit");
assert(roster.some(token => token.length === 5), "Keep string length lowering");
let seen = 0;
const missing = members.find(member => member.name === String(++seen));
assert(missing === undefined && seen === 2, "Keep effectful comparisons inside the loop");
let reads = 0;
function sample(unit: string) { reads++; return unit === "raid2"; }
const early = roster.find(unit => sample(unit));
assert(early === "raid2" && reads === 2, "find short circuits");
assert(roster.findIndex((unit, index, list) => list[index] === unit && index === 1) === 1, "zero based index");
assert(roster.every(unit => unit !== "party2") && !roster.every(unit => unit === "raid1"), "every");
const selected = roster.filter((_unit, index) => index % 2 === 0).map((unit, index) => unit + String(index));
assert(selected.length === 2 && selected[0] === "raid10" && selected[1] === "raid31", "map after filter");
const borrowed = { width: 20, key: "left" };
const original = <span value="copied" />;
function Shared() { return original; }
const first = <Shared key="one" />, second = <Shared key="two" />;
assert(first.key === "one" && second.key === "two" && first !== second && original.key === undefined, "Preserve borrowed element keys");
const spread: UIElement = <Row {...borrowed}><span value="name" /></Row>;
assert(spread.key === "left" && !("children" in borrowed), "Key survives a fresh spread table");
const nested = { ...{ width: 12, height: 6 }, x: 1 };
assert(nested.width + nested.height + nested.x === 19, "fresh spread fields");
function draw(active: boolean) {
    const labels = roster.map(unit => <span key={unit} value={unit} />);
    return <div key="group">{active ? <Pair value="first" /> : undefined}{labels}<span key="last" value="last" /></div>;
}
const visible = draw(true), hidden = draw(false);
assert(visible.key === "group" && visible.children.length === 7 && visible.children[2].key === "raid1", "fragment before list");
assert(hidden.children.length === 5 && hidden.children[4].key === "last", "nil hole before list");
const sparse = <div>{sparseLabels(first, second)}</div>;
assert(sparse.children.length === 2 && sparse.children[0] === first && sparse.children[1] === second, "Keep sparse Lua lists in order");
const wide = <button unstyled key="secure" ariaLabel="Action">
    {first}{undefined}{second}{false}{first}{second}{undefined}{first}{false}{second}{first}{second}
</button>;
assert(wide.kind === "button" && wide.props.value === "" && wide.key === "secure" && wide.children.length === 8 &&
    wide.children[7] === second, "Wide unstyled button preserves holes and child order");
const edit = <input type="text" value="unit" />;
assert(edit.kind === "editbox" && edit.props.value === "unit", "Plain input is an editbox");
const caption = <button ariaLabel="Normal">Save</button>;
assert(caption.kind === "button" && caption.props.value === "Save" && caption.children.length === 0, "Ordinary button keeps its caption");
const rows = <div>
    <Row width={10}><Pair value="a" /><Pair value="b" /></Row>
    <Row width={11}><Pair value="c" /><Pair value="d" /></Row>
    <Row width={12}><Pair value="e" /><Pair value="f" /></Row>
</div>;
const final = rows.children[2].children[2];
assert(final.kind === "text" && final.props.value === "f" && rows.children[1].props !== rows.children[2].props, "sibling template");
scope.dispose();
