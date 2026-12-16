import { hostFrames } from "../src/frame-scheduler";
import { currentScope } from "../src/reactive-scope";
import { ref, runUntracked, type ReadonlyRef } from "../src/reactivity";
import { fail } from "../src/result";
import { easeProgress } from "./ease";
import { isReducedMotion, type AnimationDefaults } from "./motion-policy";
import type { Ease } from "./spec";

export interface SlideValueOptions {
    /** Seconds to reach a new target. Defaults to 0.14. */
    readonly duration?: number;
    readonly ease?: Ease;
    /** Overrides the application-wide motion preference for this slide. */
    readonly motion?: AnimationDefaults["motion"];
}

/** Follow a reactive coordinate, continuing from the current position when the target changes. */
export function useSlide(this: void, read: (this: void) => number,
    { duration = 0.14, ease = "out", motion }: SlideValueOptions = {}): ReadonlyRef<number> {
    const scope = currentScope();
    if (scope === undefined || !scope.isActive()) throw new Error("useSlide requires an active scope");
    const intervalMs = duration * 1000;
    if (!Number.isFinite(intervalMs) || intervalMs < 0) throw new Error("Slide duration must be nonnegative and finite");

    const seed = runUntracked(read, scope.protect);
    if (!seed.ok || !Number.isFinite(seed.value)) throw new Error(seed.ok ? "Slide target must be finite" : seed.reason);
    const initial = seed.value;
    const value = ref(initial);
    const frames = hostFrames(scope);
    const nowMs = frames.nowMs;
    const job = {};
    let target = initial;
    let from = initial;
    let started = 0;

    function step(this: void) {
        const now = nowMs?.();
        if (now === undefined || !Number.isFinite(now) || isReducedMotion(motion) || now - started >= intervalMs) {
            value.value = target;
            return;
        }
        value.value = from + (target - from) * easeProgress(ease, (now - started) / intervalMs);
        return true;
    }

    const watched = scope.watch(() => ({ next: read(), reduced: isReducedMotion(motion) }), ({ next, reduced }) => {
        if (!Number.isFinite(next)) return fail("Slide target must be finite");
        if (next === target && !reduced) return;
        frames.cancel(job);
        target = next;
        from = value.value;
        const now = nowMs?.();
        if (reduced || intervalMs === 0 || from === target || now === undefined || !Number.isFinite(now)) {
            value.value = target;
            return;
        }
        started = now;
        frames.queue(job, step, { label: "Slide" });
    });
    if (!watched.ok) throw new Error(watched.reason);
    scope.onDispose(() => { frames.cancel(job); });
    return value;
}
