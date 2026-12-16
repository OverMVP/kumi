import { hostFrames } from "../src/frame-scheduler";
import { currentScope } from "../src/reactive-scope";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { fail } from "../src/result";
import { isReducedMotion, type AnimationDefaults } from "./motion-policy";

export interface SpringOptions {
    /** Natural frequency in hertz. Defaults to 4. */
    readonly frequency?: number;
    /** Distance below which a nearly stationary spring settles. Defaults to 0.01. */
    readonly precision?: number;
    readonly motion?: AnimationDefaults["motion"];
}

/** Follow a reactive target with a critically damped spring. Retargeting preserves velocity. */
export function useSpring(this: void, read: (this: void) => number,
    { frequency = 4, precision = 0.01, motion }: SpringOptions = {}): ReadonlyRef<number> {
    const scope = currentScope();
    if (scope === undefined || !scope.isActive()) throw new Error("useSpring requires an active scope");
    const rate = 2 * Math.PI * frequency;
    if (!Number.isFinite(rate) || rate <= 0) throw new Error("Spring frequency must be positive and finite");
    if (!Number.isFinite(precision) || precision <= 0) throw new Error("Spring precision must be positive and finite");
    let target = read();
    if (!Number.isFinite(target)) throw new Error("Spring target must be finite");

    const value = ref(target);
    const frames = hostFrames(scope);
    const nowMs = frames.nowMs;
    const job = {};
    let velocity = 0;
    let previous = 0;

    function settle() {
        velocity = 0;
        value.value = target;
    }

    function step(this: void) {
        const now = nowMs?.();
        if (now === undefined || !Number.isFinite(now) || isReducedMotion(motion)) return settle();
        const elapsed = Math.max(0, (now - previous) / 1000);
        previous = now;
        if (elapsed === 0) return true;

        // Closed-form critical damping preserves the same trajectory across different frame intervals.
        const distance = value.value - target;
        const tangent = (velocity + rate * distance) * elapsed;
        const decay = Math.exp(-rate * elapsed);
        const displacement = (distance + tangent) * decay;
        const nextVelocity = (velocity - rate * tangent) * decay;
        if (!Number.isFinite(displacement) || !Number.isFinite(nextVelocity)
            || Math.abs(displacement) <= precision && Math.abs(nextVelocity) / rate <= precision) return settle();

        velocity = nextVelocity;
        value.value = target + displacement;
        return true;
    }

    const watched = scope.watch(() => ({ next: read(), reduced: isReducedMotion(motion) }), ({ next, reduced }) => {
        if (!Number.isFinite(next)) return fail("Spring target must be finite");
        if (next === target && !reduced) return;
        target = next;
        const now = nowMs?.();
        if (reduced || now === undefined || !Number.isFinite(now) || value.value === target && velocity === 0) {
            frames.cancel(job);
            settle();
            return;
        }

        previous = now;
        if (frames.queued(job) === undefined) frames.queue(job, step, { label: "Spring" });
    });
    if (!watched.ok) throw new Error(watched.reason);
    scope.onDispose(() => { frames.cancel(job); });
    return value;
}
