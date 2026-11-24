import { ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import type { Frame } from "./frames";
import { validateLayoutParent } from "./layout-view";
import { api, reveal } from "./native";
import { hookScript } from "./native-hooks";

/** Center and refit the current borrowed frame without taking ownership of it. */
export function bindContainedFrame(this: void, parent: Frame, scope: RuntimeScope, read: (this: void) => Frame | undefined): Result<Cancel> {
    let current: Frame | undefined;
    let stopSampleResize: Cancel | undefined;
    let busy = false;

    function fit(frame: Frame, place: boolean): Failure | undefined {
        if (busy) return;
        const anchor = validateLayoutParent(frame, parent);
        if (!anchor.ok) return anchor;
        const [rawWidth, rawHeight] = frame.GetSize();
        const [rawAvailableWidth, rawAvailableHeight] = anchor.value.GetSize();
        const width = reveal(rawWidth) ?? 0;
        const height = reveal(rawHeight) ?? 0;
        const availableWidth = reveal(rawAvailableWidth) ?? 0;
        const availableHeight = reveal(rawAvailableHeight) ?? 0;
        const scale = width > 0 && height > 0 ? Math.min(availableWidth / width, availableHeight / height) : 0;
        const applied = reveal(frame.GetScale());
        const resize = Number.isFinite(scale) && scale > 0
            && (applied === undefined || Math.abs(applied - scale) > Math.max(1e-6, scale * 1e-6));
        if (!resize && !place) return;
        busy = true;
        const placed = scope.protect(() => {
            if (resize) frame.SetScale(scale);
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

    const holder = hookScript(parent, "OnSizeChanged", () => { if (current !== undefined) refit(current); }, scope);
    if (!holder.ok) return holder;
    const observed = scope.watchEffect(() => {
        busy = true;
        const next = scope.protect(read);
        busy = false;
        if (!next.ok) return next;
        if (!scope.isActive()) return;
        const frame = next.value;
        if (current === frame) return frame === undefined ? undefined : fit(frame, false);
        disconnectSample();
        if (frame === undefined) return;
        const sample = hookScript(frame, "OnSizeChanged", () => refit(frame), scope);
        if (!sample.ok) return sample;
        current = frame;
        stopSampleResize = sample.value;
        const placed = fit(frame, true);
        if (placed !== undefined) disconnectSample();
        return placed;
    });
    if (!observed.ok) {
        holder.value();
        disconnectSample();
        return observed;
    }
    const stop = () => {
        observed.value();
        holder.value();
        disconnectSample();
    };
    const cleanup = scope.onDispose(stop);
    if (!cleanup.ok) {
        stop();
        return cleanup;
    }
    return ok(() => { cleanup.value(); stop(); });
}
