import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { createFrame, type FontString, type Frame, type FrameParent } from "./frames";
import { hookScript } from "./native-hooks";
import { isSecret, reveal } from "./native";
import { protect } from "./protect";

type RightAnchor = Pick<FontString, "SetPoint">;
type HorizontalEdge = "LEFT" | "RIGHT";

interface HolderPort {
    current(this: void): Frame | undefined;
    assign(this: void, frame: Frame): void;
}

function anchorRight(region: RightAnchor, target: FrameParent, inset: number, edge: HorizontalEdge) {
    region.SetPoint("RIGHT", target, edge, -inset, 0);
}

/** Replace the native right point without taking over the region's other anchors. */
export function setNativeRightInset(this: void, region: RightAnchor, target: FrameParent, inset: number,
    edge: HorizontalEdge = "RIGHT"): Result<void> {
    if (isSecret(inset) || !Number.isFinite(inset)) return fail("Native right inset is unreadable");
    return protect(() => anchorRight(region, target, inset, edge));
}

function captureControl(control: Frame) {
    const parent = control.GetParent();
    const count = reveal(control.GetNumPoints());
    if (isSecret(parent) || count === undefined) return fail("The native control placement is unreadable");
    const points: Parameters<Frame["SetPoint"]>[] = [];
    for (let index = 1; index <= count; index++) {
        const [rawPoint, relative, edge, x, y] = control.GetPoint(index);
        const point = reveal(rawPoint);
        if (point === undefined || isSecret(relative) || isSecret(edge) || isSecret(x) || isSecret(y)) {
            return fail("A native control anchor is unreadable");
        }
        points.push([point, reveal(relative) as FrameParent | undefined, reveal(edge), reveal(x), reveal(y)]);
    }
    return ok({ parent: parent as FrameParent | undefined, points });
}

/** Wrap a caller-owned control in a wider holder. Only the width subscription ends with the scope. */
export function mountNativeWidthReserve(this: void, parent: Frame, control: Frame, inset: number, slot: HolderPort,
    scope: RuntimeScope): Result<void> {
    if (isSecret(inset) || !Number.isFinite(inset) || inset < 0) return fail("Invalid native width reserve");
    if (!scope.isActive()) return fail("The reactive scope has been disposed");
    const captured = scope.protect(() => captureControl(control));
    const original = captured.ok ? captured.value : captured;
    if (!original.ok) return original;
    const { parent: previousParent, points } = original.value;
    let holder: Frame | undefined;
    let published = false;
    const installed = scope.protect(() => {
        if (reveal(slot.current()) !== control) return fail("The slot no longer owns the native control");
        const host = createFrame("Frame", undefined, parent);
        holder = host;
        const width = reveal(control.GetWidth());
        const height = reveal(control.GetHeight());
        if (width !== undefined && height !== undefined) host.SetSize(width + inset, height);
        published = true;
        slot.assign(host);
        // A legacy setter can keep exposing the control while using the holder only for layout.
        const selected = reveal(slot.current());
        if (!scope.isActive() || (selected !== host && selected !== control)) return fail("The slot changed during native control placement");
        const currentParent = control.GetParent();
        if (isSecret(currentParent) || (currentParent !== previousParent && currentParent !== host)) {
            return fail("The native control changed owner during placement");
        }
        control.SetParent(host);
        if (reveal(control.GetParent()) !== host) return fail("The client did not adopt the native control");
        if (reveal(slot.current()) !== selected) return fail("The slot changed during native control placement");
        control.ClearAllPoints();
        anchorRight(control, host, inset, "RIGHT");
        const stillOwned = () => reveal(slot.current()) === selected && reveal(control.GetParent()) === host;
        if (!stillOwned()) return fail("The native control changed owner during placement");
        const resized = hookScript(control, "OnSizeChanged", (_, observedWidth) => {
            if (!stillOwned()) return;
            const measured = reveal(observedWidth);
            if (measured !== undefined) host.SetWidth(measured + inset);
        }, scope);
        return resized.ok ? ok(undefined) : resized;
    });
    const result = installed.ok ? installed.value : installed;
    const host = holder;
    if (result.ok || host === undefined) return result;

    const cleanup = scope.protect(() => {
        if (!published) { host.Hide(); return; }
        const current = reveal(slot.current());
        if (current !== host && current !== control) return;
        const owner = control.GetParent();
        if (isSecret(owner) || (owner !== host && owner !== previousParent)) return;
        const released = scope.protect(() => slot.assign(control));
        const selected = reveal(slot.current());
        if (selected === host) return released.ok ? fail("The slot retained the failed native control holder") : released;
        if (selected !== control) return;
        const currentParent = control.GetParent();
        if (isSecret(currentParent) || (currentParent !== host && currentParent !== previousParent)) return;
        if (currentParent !== previousParent) control.SetParent(previousParent);
        if (reveal(control.GetParent()) !== previousParent) return fail("The original native control parent was not restored");
        control.ClearAllPoints();
        for (const [point, relative, edge, x, y] of points) control.SetPoint(point, relative, edge, x, y);
        host.Hide();
        return released.ok ? undefined : released;
    });
    const failure = cleanup.ok ? cleanup.value : cleanup;
    return failure === undefined ? result : fail(result.reason + ". Could not restore the native control: " + failure.reason);
}
