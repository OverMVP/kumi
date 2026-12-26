import { createRuntime } from "../../src/runtime";
import { bindValue, createElement, ref, type Binding, type UIElement } from "@kumi/core";
import { computed, defineStore } from "@kumi/state";
import { protect } from "../../wow/protect";

declare function assert(this: void, value: boolean, reason: string): asserts value;
declare function print(this: void, message: string): void;

const active = ref(true);
const amount = ref(0.9);
const fallback = ref(0.5);
const runtime = createRuntime(() => () => {}, failure => { throw new Error(failure.reason); }, protect);
const scope = runtime.scope();
const __kumiDerived = 3;
let writes = 0, last = 0, clicks = 0;
const panel: UIElement = <div opacity={active.value ? amount.value : fallback.value} shown={active.value}
    onClick={() => { clicks++; }} />;
assert(panel.kind === "frame" && panel.props.shown === active && __kumiDerived === 3, "Forward a direct ref");
const opacity = panel.props.opacity;
assert(typeof opacity === "object", "Compound expression must be lazy");
const failed = bindValue<number>(scope, opacity, value => { writes++; last = value; });
if (failed) throw new Error(failed.reason);
function check(expected: number, value: number) {
    runtime.frameJobs.step(true);
    assert(writes === expected && last === value && clicks === 0, "Branch dependencies and handlers");
}
check(1, 0.9);
fallback.value = 0.4;
check(1, 0.9);
active.value = false;
check(2, 0.4);
amount.value = 0.75;
check(2, 0.4);
fallback.value = 0.2;
check(3, 0.2);

function Label(props: { opacity: Binding<number> }) {
    return <span value="name" opacity={props.opacity} />;
}
const label: UIElement = <Label opacity={active.value ? 1 : 0.5} />;
const native: UIElement = <texture width={32} height={32} src={123} opacity={active.value ? 1 : 0.5} />;
function verify(value: number) {
    assert(label.kind === "text" && typeof label.props.opacity === "object" && label.props.opacity.value === value,
        "Binding on a styled component");
    assert(native.kind === "texture" && typeof native.props.opacity === "object" && native.props.opacity.value === value,
        "Native texture binding");
}
verify(0.5);
active.value = true;
verify(1);
check(4, 0.75);
const plain = { value: 3 };
const staticNode: UIElement = <span value="plain" width={plain.value + 2} />;
assert(staticNode.kind === "text" && staticNode.props.width === 5, "Plain data stays static");
let order = "";
function size(mark: string) { order += mark; return 24; }
function choose(read: boolean) { return read ? () => { order += "g"; return amount.value; } : 0.1; }
const nodeRef = () => { order += "n"; };
const vars = { "--tint": "#FF0000" };
const slot: UIElement = <texture width={size("a")} opacity={choose(true)} height={size("b")}
    className={{ className: "slot", color: "var(--tint)" }} cssVars={vars} style={{ maskImage: { path: "round" } }}
    nodeRef={nodeRef} src={321} />;
assert(order === "ab" && slot.kind === "texture" && slot.props.nodeRef === nodeRef, "Source order and lazy callbacks");
assert(slot.props.className === "slot" && slot.props.style?.maskImage?.path === "round"
    && slot.props.style.color === "var(--tint)" && slot.props.cssVars === vars, "Class, local style and variables");
assert(typeof slot.props.opacity === "object" && slot.props.opacity.value === 0.75
    && String(order) === "abg", "Only the dynamic getter runs at read time");
const cropped: UIElement = <texture src={321} maskPath={active.value ? "rounded" : "square"} />;
assert(cropped.kind === "texture" && typeof cropped.props.maskPath === "object"
    && cropped.props.maskPath.value === "rounded", "Dynamic texture masks use a live binding");
active.value = false;
assert(String(cropped.props.maskPath.value) === "square", "Changing the shape updates the mask");
active.value = true;
const caption: UIElement = <span value="name" nativeTextFormat="[%s]" />;
assert(caption.kind === "text" && caption.props.nativeTextFormat === "[%s]", "Preserve native formatting");
const useDimensions = defineStore("fixture-dimensions", () => {
    const size = ref(12);
    return { size, double: computed(() => size.value * 2), padding: 3 };
});
const dimensions = useDimensions(scope);
const clamped = scope.computed(() => dimensions.double < 100);
const box: UIElement = <div width={dimensions.size + 2} height={dimensions.double} shown={clamped.value} />;
assert(box.kind === "frame" && box.props.shown === clamped, "Forward a plain computed ref");
const width = box.props.width;
const height = box.props.height;
assert(typeof width === "object" && typeof height === "object", "Live setup fields");
function checkDimensions(size: number) {
    dimensions.size = size;
    assert(width !== undefined && typeof width === "object" && width.value === size + 2, "Reactive store scalar");
    assert(height !== undefined && typeof height === "object" && height.value === size * 2, "Computed store field");
    assert(clamped.value === (size * 2 < 100), "Composed computed");
}
checkDimensions(12);
checkDimensions(90);
const icon = ref<number | undefined>(undefined);
const toast: UIElement = <div shown={icon.value !== undefined} />;
assert(toast.kind === "frame" && typeof toast.props.shown === "object", "Live toast visibility");
const shown = toast.props.shown;
let visibility = "";
const issue = bindValue<boolean>(scope, shown, value => { visibility += value ? "1" : "0"; });
if (issue) throw new Error(issue.reason);
icon.value = 42;
assert(shown.value === true && String(visibility) === "0", "Fresh read before the queued frame");
runtime.frameJobs.step(true);
icon.value = 43;
runtime.frameJobs.step(true);
assert(String(visibility) === "01", "An icon swap leaves visibility unchanged");
scope.dispose();
icon.value = undefined;
active.value = false;
check(4, 0.75);
assert(String(visibility) === "01", "No rendering after unmount");
print("JSX automatic scalar bindings, conditional subscriptions and disposal OK");
