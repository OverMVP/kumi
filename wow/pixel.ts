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
