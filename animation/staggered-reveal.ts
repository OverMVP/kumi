import { easeProgress } from "./ease";
import { useSlide, type SlideValueOptions } from "./slide";

export interface StaggeredRevealOptions extends SlideValueOptions {
    /** Seconds between the start of adjacent items. Defaults to 0.024. */
    readonly stagger?: number;
}

export interface StaggeredReveal {
    /** Eased progress from 0 to 1 for one item, using a zero-based index. */
    progress(this: void, index: number): number;
    /** Keep the container visible through the exit. */
    visible(this: void): boolean;
}

/** Reveal a fixed group in order, then close in reverse using the same timeline. */
export function useStaggeredReveal(this: void, open: (this: void) => boolean, count: number,
    { duration = 0.2, stagger = 0.024, ease = "out", motion }: StaggeredRevealOptions = {}): StaggeredReveal {
    if (!Number.isInteger(count) || count < 1) throw new Error("Staggered reveal requires a positive item count");
    if (!Number.isFinite(duration) || duration < 0 || !Number.isFinite(stagger) || stagger < 0) {
        throw new Error("Staggered reveal timings must be nonnegative and finite");
    }
    const total = duration === 0 ? 0 : duration + (count - 1) * stagger;
    const timeline = useSlide(() => open() ? 1 : 0, { duration: total, ease: "linear", motion });

    return {
        progress(index) {
            const position = timeline.value;
            if (position === 0 || position === 1 || duration === 0) return position;
            return easeProgress(ease, (position * total - index * stagger) / duration);
        },
        visible: () => open() || timeline.value > 0,
    };
}
