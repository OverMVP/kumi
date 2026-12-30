import { ref } from "../src/reactivity";

/** Reduced motion skips one-shot motion and freezes looping native animations. */
export type MotionMode = "full" | "reduced";

export interface AnimationDefaults {
    /** Read when an animation has no `motion` option of its own. */
    motion?: (this: void) => MotionMode;
    /** Seconds per smooth wheel movement. Read on input. Zero scrolls immediately. */
    scrollDuration?: (this: void) => number;
}

const defaultMotion = ref<AnimationDefaults["motion"]>(undefined);
let wheelDuration: AnimationDefaults["scrollDuration"];

/** Set application-wide defaults for animations and wheel scrolling. */
export function configureAnimations(this: void, options: AnimationDefaults): void {
    wheelDuration = options.scrollDuration;
    defaultMotion.value = options.motion;
}

/** @internal The wheel driver samples the preference once per new target. */
export function scrollDuration(this: void): number {
    return wheelDuration?.() ?? 0.14;
}

export function isReducedMotion(this: void, motion?: AnimationDefaults["motion"]): boolean {
    return (motion ?? defaultMotion.value)?.() === "reduced";
}
