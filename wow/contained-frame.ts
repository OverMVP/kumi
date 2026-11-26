import { fail, ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import type { Frame } from "./frames";
import { validateLayoutParent } from "./layout-view";
import { api, reveal } from "./native";
import { hookScript } from "./native-hooks";

interface ContainedFrameOptions {
    /** Keep the frame's own scale and dimensions and only center it. */
    readonly centerOnly?: boolean;
    /** Maximum multiplier relative to the frame's scale when the supplier hands it over. */
    readonly maxGrow?: number;
    readonly unmeasuredScale?: number;
}

type FrameSource = (this: void) => Frame | false | undefined;

/** Place a borrowed frame as its owner supplies samples. False keeps the current frame. */
export function createContainedFrame(this: void, parent: Frame, scope: RuntimeScope, options: ContainedFrameOptions = {}) {
    const { centerOnly, maxGrow, unmeasuredScale } = options;
    if ((maxGrow !== undefined && (!Number.isFinite(maxGrow) || maxGrow <= 0))
        || (unmeasuredScale !== undefined && (!Number.isFinite(unmeasuredScale) || unmeasuredScale <= 0))) {
        return fail("Invalid contained frame scale");
    }
    let current: Frame | undefined;
    let stopSampleResize: Cancel | undefined;
    let busy = false;
    let active = true;
    let maximum: number | undefined;

    function measureScale(frame: Frame, host: Frame) {
        const [rawWidth, rawHeight] = frame.GetSize();
        const [rawAvailableWidth, rawAvailableHeight] = host.GetSize();
        const width = reveal(rawWidth) ?? 0;
        const height = reveal(rawHeight) ?? 0;
        const availableWidth = reveal(rawAvailableWidth) ?? 0;
        const availableHeight = reveal(rawAvailableHeight) ?? 0;
        const fitted = width > 0 && height > 0 ? Math.min(availableWidth / width, availableHeight / height, maximum ?? Infinity) : 0;
        return Number.isFinite(fitted) && fitted > 0 ? fitted : unmeasuredScale;
    }

    function fit(frame: Frame, place: boolean): Failure | undefined {
        if (busy || (centerOnly && !place)) return;
        const anchor = validateLayoutParent(frame, parent);
        if (!anchor.ok) return anchor;
        const scale = centerOnly ? undefined : measureScale(frame, anchor.value);
        const applied = scale === undefined ? undefined : reveal(frame.GetScale());
        const resize = scale !== undefined && (applied === undefined || Math.abs(applied - scale) > Math.max(1e-6, scale * 1e-6));
        if (!resize && !place) return;
        busy = true;
        const placed = scope.protect(() => {
            if (resize && scale !== undefined) frame.SetScale(scale);
            if (place) {
                frame.ClearAllPoints();
                frame.SetPoint("CENTER", anchor.value, "CENTER");
            }
        });
        busy = false;
        return placed.ok ? undefined : placed;
    }

    function refit(frame: Frame) {
        if (frame !== current) return;
        const failure = fit(frame, false);
        if (failure !== undefined) api.geterrorhandler()(failure.reason);
    }

    function disconnectSample() {
        stopSampleResize?.();
        stopSampleResize = undefined;
        current = undefined;
    }

    const holder = centerOnly ? undefined
        : hookScript(parent, "OnSizeChanged", () => { if (current !== undefined) refit(current); }, scope);
    if (holder?.ok === false) return holder;

    function update(this: void, read: FrameSource): Failure | undefined {
        if (!active || busy || !scope.isActive()) return;
        busy = true;
        const next = scope.protect(read);
        busy = false;
        if (!next.ok) return next;
        if (!active || !scope.isActive() || next.value === false) return;
        const frame = next.value;
        if (!centerOnly && frame !== undefined && maxGrow !== undefined) {
            const own = reveal(frame.GetScale()) ?? 1;
            maximum = Number.isFinite(own) && own > 0 ? own * maxGrow : 0;
        }
        if (current === frame) return frame === undefined ? undefined : fit(frame, false);
        disconnectSample();
        if (frame === undefined) return;
        const sample = centerOnly ? undefined : hookScript(frame, "OnSizeChanged", () => refit(frame), scope);
        if (sample?.ok === false) return sample;
        current = frame;
        stopSampleResize = sample?.value;
        const placed = fit(frame, true);
        if (placed !== undefined) disconnectSample();
        return placed;
    }

    const stop = () => {
        active = false;
        holder?.value();
        disconnectSample();
    };
    const cleanup = scope.onDispose(stop);
    if (!cleanup.ok) {
        stop();
        return cleanup;
    }
    const dispose = () => { cleanup.value(); stop(); };
    return ok({ update, dispose });
}

/** Center and refit the current borrowed frame without taking ownership of it. */
export function bindContainedFrame(this: void, parent: Frame, scope: RuntimeScope, read: (this: void) => Frame | undefined): Result<Cancel> {
    const created = createContainedFrame(parent, scope);
    if (!created.ok) return created;
    const { update, dispose } = created.value;
    const observed = scope.watchEffect(() => update(read));
    if (!observed.ok) {
        dispose();
        return observed;
    }
    return ok(() => { observed.value(); dispose(); });
}
