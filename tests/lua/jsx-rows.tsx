import { createRuntime } from "../../src/runtime";
import { bindValue, createElement, ref, type UIElement } from "@kumi/core";
import { protect } from "../../wow/protect";

declare function assert(this: void, value: boolean, reason: string): asserts value;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function allocated(this: void, run: () => void): number;

loadstring(`
function allocated(run)
    collectgarbage("collect")
    collectgarbage("stop")
    local before = collectgarbage("count")
    run()
    local delta = collectgarbage("count") - before
    collectgarbage("restart")
    return delta
end
`)();

// Text + Meter for members and plates, texture + timer + label for action slots.
function exercise(size: number, actions: boolean, fast: boolean) {
    const runtime = createRuntime(() => () => {}, failure => { throw new Error(failure.reason); }, protect);
    const owner = runtime.scope();
    const health = ref(83);
    const name = ref("Gol");
    const count = ref("3");
    let writes = 0, latest = "";
    function write(value: string) { writes++; latest = value; }
    function row(i: number) {
        const label = i === 0 ? (actions ? count : name) : ref("Other");
        const text: UIElement = fast ? <span className="label" value={label} nativeMaxLines={1} />
            : createElement("span", { className: "label", value: label, nativeMaxLines: 1 });
        assert(text.kind === "text" && text.props.value === label, "Preserve the text binding");
        const failed = bindValue(owner, text.props.value, write);
        if (failed) throw new Error(failed.reason);
        if (actions) {
            const icon: UIElement = fast ? <texture width={32} height={32} src={123} />
                : createElement("texture", { width: 32, height: 32, src: 123 });
            const timer: UIElement = fast ? <cooldown width={32} height={32} />
                : createElement("cooldown", { width: 32, height: 32 });
            assert(icon.kind === "texture" && icon.props.src === 123 && timer.kind === "cooldown", "Action artwork");
        } else {
            const bar: UIElement = fast ? <statusbar min={0} max={100} value={health} smooth />
                : createElement("statusbar", { min: 0, max: 100, value: health, smooth: true });
            assert(bar.kind === "statusbar" && bar.props.value === health && bar.props.smooth === true, "Meter");
        }
    }
    const mount = allocated(() => { for (let i = 0; i < size; i++) row(i); });
    assert(writes === size, "One initial text write per owner");
    const reading = actions ? count : name;
    const update = allocated(() => { reading.value = actions ? "4" : "Kalo"; runtime.frameJobs.step(true); });
    assert(Number(writes) === size + 1 && latest === reading.value, "Only the first label changes");
    const reuse = allocated(() => { reading.value = "Reassigned"; runtime.frameJobs.step(true); });
    const idle = allocated(() => { runtime.frameJobs.step(true); });
    const dispose = allocated(() => { owner.dispose(); });
    reading.value = "Gone";
    runtime.frameJobs.step(true);
    assert(Number(writes) === size + 2 && String(latest) === "Reassigned", "No stale writes");
    print((fast ? "JSX " : "generic ") + size + " KiB mount/update/rebind/idle/dispose " +
        mount + "/" + update + "/" + reuse + "/" + idle + "/" + dispose);
    return mount;
}
function compare(size: number, actions: boolean) {
    const generic = exercise(size, actions, false);
    const direct = exercise(size, actions, true);
    assert(direct < generic, "Specializing repeated native leaves must reduce setup allocations");
}
compare(5, false);
compare(40, false);
compare(20, false);
compare(96, true);

// Match the optional surface of Forever's Image. The final field can be absent or false.
function wide(desaturated?: boolean): UIElement {
    return <texture src={123} width={32} height={32} shown={true} opacity={1} className="slot"
        ref={undefined} nodeRef={undefined} anchor={undefined} nativePixelSnap={undefined}
        style={undefined} cssVars={undefined} inheritColor={undefined} texCoords={undefined}
        blendMode={undefined} rotation={undefined} nativeDesaturated={desaturated} />;
}
for (const state of [false, true]) {
    const icon = wide(state);
    assert(icon.kind === "texture" && icon.props.nativeDesaturated === state, "Keep the last optional texture field");
}
const wideCost = allocated(() => {
    for (let i = 0; i < 96; i++) {
        const icon = wide();
        assert(icon.kind === "texture" && icon.props.src === 123 && icon.props.nativeDesaturated === undefined,
            "Preserve sparse textures");
    }
});
print("96 sparse texture elements KiB " + wideCost);
