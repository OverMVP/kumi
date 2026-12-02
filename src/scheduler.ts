import { direct, fail, ok, type Failure, type Protect, type Result } from "./result";
import { createFrameDriver, createFrameScheduler, type FrameDriver, type FrameLimits, type FrameScheduler } from "./frame-scheduler";
import type { OwnedReadonlyArray } from "./owned-collections";
import type { ComputedEquality } from "./reactivity";

export type Cancel = (this: void) => void;
export type Job = (this: void) => void | Failure;
export type Clock = (this: void, seconds: number, job: Job) => Cancel;

export interface Scheduler {
    after: Clock;
    protect: Protect;
    frames: FrameScheduler;
    queue: (this: void, job: Job) => void;
    cancel: (this: void, job: Job) => void;
    /** Runs after pending reactive work and the updates it schedules. */
    nextTick: (this: void, job: Job) => void;
}

export interface SchedulerOptions extends FrameLimits {
    driver?: FrameDriver;
    /** @internal Host rule for comparing the readable payload of two computed results. */
    computedEquals?: ComputedEquality;
}

interface ReactiveJob {
    readonly run: Job;
    queued?: ReactiveRun;
}
interface ReactiveCause {
    readonly effect: ReactiveJob;
    readonly previous?: ReactiveCause;
    readonly attempts: number;
    reported?: true;
}
interface ReactiveRun {
    callback: Job;
    cause: ReactiveCause;
    batch: ReactiveBatch;
}
interface ReactiveBatch {
    readonly order: number;
    pending: number;
    closed?: { next: ReactiveBatch; callback: Job };
}

const reaction = { label: "Reactive update" };
const tick = { label: "Next tick" };
const timerJob = { label: "Scheduled timer" };

export function createScheduler(clock: Clock, onError?: (this: void, error: Failure) => void, protect: Protect = direct,
    options: SchedulerOptions = {}): Scheduler {
    const frames = createFrameScheduler(options.driver ?? createFrameDriver(clock), options, onError, protect);
    const effects = new WeakMap<Job, ReactiveJob>();
    let openBatch: ReactiveBatch = { order: 0, pending: 0 };
    let firstBatch = openBatch;
    let active: ReactiveRun | undefined;

    function releaseCallbacks() {
        while (firstBatch.pending === 0 && firstBatch.closed) {
            const closed = firstBatch.closed;
            firstBatch = closed.next;
            frames.queue(closed, closed.callback, tick);
        }
    }

    function queue(job: Job) {
        let effect = effects.get(job);
        if (!effect) {
            let entry: ReactiveJob;
            function run(this: void) {
                const queued = entry.queued;
                if (!queued) return;
                entry.queued = undefined;
                const previous = active;
                active = queued;
                const result = protect(queued.callback);
                active = previous;
                queued.batch.pending--;
                releaseCallbacks();
                return result.ok ? result.value : result;
            }
            entry = { run };
            effects.set(job, entry);
            effect = entry;
        }
        const batch = active?.batch ?? openBatch;
        if (effect.queued) {
            // An external invalidation refreshes the cause without moving the queued job.
            if (!active && effect.queued.cause.previous) effect.queued.cause = { effect, attempts: 1 };
            if (batch.order < effect.queued.batch.order) {
                // An older batch now also depends on this already queued job.
                effect.queued.batch.pending--;
                effect.queued.batch = batch;
                batch.pending++;
            }
            return;
        }
        // Count returns to this effect along the causal chain, including across frames.
        let previous = active?.cause;
        while (previous && previous.effect !== effect) previous = previous.previous;
        if (previous?.attempts === 100) {
            if (!previous.reported) {
                previous.reported = true;
                onError?.(fail("Reactive updates did not settle"));
            }
            return;
        }
        effect.queued = { callback: job, cause: { effect, previous: active?.cause, attempts: (previous?.attempts ?? 0) + 1 }, batch };
        batch.pending++;
        frames.queue(effect.run, effect.run, reaction);
    }

    function cancel(job: Job) {
        const effect = effects.get(job);
        effects.delete(job);
        if (!effect?.queued) return;
        effect.queued.batch.pending--;
        effect.queued = undefined;
        frames.cancel(effect.run);
        releaseCallbacks();
    }

    function after(seconds: number, job: Job) {
        const key = {};
        const timer = clock(seconds, () => { frames.queue(key, job, timerJob); });
        return () => {
            timer();
            frames.cancel(key);
        };
    }

    function nextTick(job: Job) {
        const closed = openBatch;
        openBatch = { order: closed.order + 1, pending: 0 };
        closed.closed = { next: openBatch, callback: job };
        releaseCallbacks();
    }

    return { after, protect, frames, queue, cancel, nextTick };
}

export type RoutineStep = Job | { wait: number };

export function wait(seconds: number): RoutineStep {
    return { wait: seconds };
}

export function createRoutine(scheduler: Scheduler, steps: readonly RoutineStep[]) {
    const sequence = steps as OwnedReadonlyArray<RoutineStep>;
    let cancelWait: Cancel | undefined;
    let generation = 0;

    function cancel() {
        generation++;
        cancelWait?.();
        cancelWait = undefined;
    }

    function start(): Result<void> {
        cancel();
        const run = generation;
        let index = 0;

        function advance(): void | Failure {
            if (run !== generation) return;
            cancelWait = undefined;
            while (run === generation && index < sequence.length) {
                const step = sequence[index++];
                if (typeof step === "function") {
                    const result = step();
                    if (result) return result;
                } else {
                    cancelWait = scheduler.after(step.wait, advance);
                    return;
                }
            }
        }

        const result = scheduler.protect(advance);
        if (!result.ok) {
            cancel();
            return result;
        }
        return result.value ?? ok(undefined);
    }

    return { start, cancel };
}
