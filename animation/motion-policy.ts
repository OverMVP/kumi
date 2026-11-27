import { ref } from "../src/reactivity";

/** Reduced motion skips one-shot motion and freezes looping native animations. */
export type MotionMode = "full" | "reduced";

export interface AnimationDefaults {
    /** Read when an animation has no `motion` option of its own. */
    motion?: (this: void) => MotionMode;
}

const defaultMotion = ref<AnimationDefaults["motion"]>(undefined);

/** Set application-wide defaults for native animations and reactive slides. */
export function configureAnimations(this: void, options: AnimationDefaults): void {
    defaultMotion.value = options.motion;
}

export function isReducedMotion(this: void, motion?: AnimationDefaults["motion"]): boolean {
    return (motion ?? defaultMotion.value)?.() === "reduced";
}
