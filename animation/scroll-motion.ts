import { hostFrames } from "../src/frame-scheduler";
import { easeProgress } from "./ease";
import { isReducedMotion, scrollDuration } from "./motion-policy";
import type { RuntimeScope } from "../src/runtime";
import { clamp, isFiniteNumber } from "../utils/number";

export interface ScrollMotionOptions {
    readonly smooth?: boolean;
    reduceMotion?(this: void): boolean;
    readOffset(this: void): number | undefined;
    readRange(this: void): number | undefined;
    applyOffset(this: void, offset: number): void;
}

interface ScrollRun {
    readonly from: number;
    readonly target: number;
    readonly started: number;
    readonly durationMs: number;
    applied: number;
}

const wheelStep = 30;

/** Share wheel motion between native ScrollFrames and JSX clipping viewports. */
export function createScrollMotion(this: void, scope: RuntimeScope, options: ScrollMotionOptions) {
    const frames = hostFrames(scope);
    const job = {};
    let run: ScrollRun | undefined;

    function cancel(this: void) {
        run = undefined;
        frames.cancel(job);
    }

    function reduced() { return options.reduceMotion?.() ?? isReducedMotion(); }

    let pendingOffset = 0;
    function writeOffset(this: void) {
        options.applyOffset(pendingOffset);
    }

    function apply(offset: number) {
        pendingOffset = offset;
        const written = scope.protect(writeOffset);
        if (!written.ok) return written;
    }

    function setOffset(this: void, value: number) {
        cancel();
        if (!scope.isActive() || !isFiniteNumber(value)) return;
        const range = options.readRange();
        if (!isFiniteNumber(range)) return;
        const failure = apply(clamp(value, 0, Math.max(0, range)));
        if (failure !== undefined) scope.nextTick(() => failure);
    }

    function step(this: void) {
        const active = run;
        if (active === undefined) return;
        const current = options.readOffset();
        const range = options.readRange();
        if (current !== active.applied || !isFiniteNumber(range)) { run = undefined; return; }
        const now = frames.nowMs?.();
        const progress = reduced() || !isFiniteNumber(now) || now < active.started ? 1 : (now - active.started) / active.durationMs;
        const limit = Math.max(0, range);
        const target = clamp(active.target, 0, limit);
        const next = clamp(active.from + (target - active.from) * easeProgress("out", progress), 0, limit);
        if (next !== current) {
            const failure = apply(next);
            if (failure !== undefined) { cancel(); return failure; }
        }
        if (run !== active) return;
        if (progress >= 1 || next === target) { run = undefined; return; }
        active.applied = options.readOffset() ?? next;
        return true;
    }

    function wheel(this: void, delta: number) {
        if (!scope.isActive() || !isFiniteNumber(delta) || delta === 0) return;
        const current = options.readOffset();
        const range = options.readRange();
        if (!isFiniteNumber(current) || !isFiniteNumber(range)) return;
        const active = run?.applied === current ? run : undefined;
        const limit = Math.max(0, range);
        const destination = clamp(active?.target ?? current, 0, limit);
        const target = clamp(destination - delta * wheelStep, 0, limit);
        const now = frames.nowMs?.();
        if (options.smooth !== true || reduced() || !isFiniteNumber(now) || range <= 0) { setOffset(target); return; }
        const duration = scrollDuration();
        if (!isFiniteNumber(duration) || duration <= 0) { setOffset(target); return; }
        if (target === active?.target) return;
        if (target === current) { cancel(); return; }
        run = { from: current, target, started: now, durationMs: duration * 1000, applied: current };
        frames.queue(job, step, { label: "Wheel scroll" });
    }

    scope.onDispose(cancel);
    return { wheel, setOffset, cancel };
}
