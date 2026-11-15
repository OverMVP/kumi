import type { Ease } from "./spec";

/** Native AnimationGroup smoothing names. */
export type NativeSmoothing = "NONE" | "IN" | "OUT" | "IN_OUT";

const smoothing: Readonly<Record<Ease, NativeSmoothing>> = { linear: "NONE", in: "IN", out: "OUT", inOut: "IN_OUT" };
const easeNames: Readonly<Record<NativeSmoothing, Ease>> = { NONE: "linear", IN: "in", OUT: "out", IN_OUT: "inOut" };

export function nativeSmoothing(ease: Ease): NativeSmoothing {
    return smoothing[ease];
}

export function easeFromSmoothing(value: NativeSmoothing): Ease {
    return easeNames[value];
}

/**
 * Cubic curves for frame-driven tweens. They match the Lua Motion engine and the motion spec,
 * so a tween and a native animation with the same name feel alike.
 */
export function easeProgress(ease: Ease, progress: number): number {
    const t = progress <= 0 ? 0 : progress >= 1 ? 1 : progress;
    if (ease === "linear") return t;
    if (ease === "in") return t * t * t;
    if (ease === "out") return 1 - (1 - t) * (1 - t) * (1 - t);
    if (t < 0.5) return 4 * t * t * t;
    const rest = -2 * t + 2;
    return 1 - rest * rest * rest / 2;
}
