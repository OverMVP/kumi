import { currentScope } from "../src/reactive-scope";
import { ref } from "../src/reactivity";
import { ok } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { createEventDispatcher } from "./event-dispatcher";
import type { Frame } from "./frames";
import { api, reveal } from "./native";

const display = createEventDispatcher();

/** Effective scale for a native region whose local unit is one display pixel. */
export function physicalPixelScale(this: void): number | undefined {
    const [, height] = api.GetPhysicalScreenSize();
    const screen = reveal(height);
    return typeof screen === "number" && Number.isFinite(screen) && screen > 0 ? 768 / screen : undefined;
}

/** Local UI units occupied by a single physical display pixel. */
export function physicalPixel(this: void, frame: Pick<Frame, "GetEffectiveScale">): number {
    const [, height] = api.GetPhysicalScreenSize();
    const scale = reveal(frame.GetEffectiveScale());
    const screen = reveal(height);
    return typeof scale === "number" && Number.isFinite(scale) && scale > 0
        && typeof screen === "number" && Number.isFinite(screen) && screen > 0 ? 768 / screen / scale : 1;
}

export function snapPixel(this: void, value: number, unit: number): number {
    return Math.floor(value / unit + 0.5) * unit;
}

export function watchDisplayMetrics(this: void, scope: RuntimeScope, refresh: (this: void) => void) {
    const scale = display.on(scope, "UI_SCALE_CHANGED", refresh);
    if (!scale.ok) return scale;
    const size = display.on(scope, "DISPLAY_SIZE_CHANGED", refresh);
    if (!size.ok) { scale.value(); return size; }
    return ok(undefined);
}

/** Follow the display pixel in an owned frame's local units. Read the frame's authored scale in readScale. */
export function useFramePixel(this: void, readScale: (this: void) => number) {
    const scope = currentScope();
    if (scope === undefined) throw new Error("useFramePixel needs an active scope");
    const pixel = ref(1);
    let frame: Pick<Frame, "GetEffectiveScale"> | undefined;

    function refresh(this: void): void {
        if (frame !== undefined) pixel.value = physicalPixel(frame);
    }
    function schedule(this: void): void { scope?.nextTick(refresh, "Next tick / refresh pixels"); }
    function bind(this: void, value?: Pick<Frame, "GetEffectiveScale">): void {
        frame = value;
        refresh();
    }

    const subscription = watchDisplayMetrics(scope, schedule);
    if (!subscription.ok) throw new Error(subscription.reason);
    const scaled = scope.watch(readScale, schedule);
    if (!scaled.ok) throw new Error(scaled.reason);
    return { pixel, refresh, bind };
}
