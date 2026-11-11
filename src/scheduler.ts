import { direct, fail, ok, type Failure, type Protect, type Result } from "./result";
import { createFrameDriver, createFrameScheduler, type FrameDriver, type FrameLimits, type FrameScheduler } from "./frame-scheduler";

export type Cancel = (this: void) => void;
export type Job = (this: void) => void | Failure;
export type Clock = (this: void, seconds: number, job: Job) => Cancel;

export interface Scheduler {
    after: Clock;
    protect: Protect;
    frames: FrameScheduler;
    queue: (this: void, job: Job) => void;
    cancel: (this: void, job: Job) => void;
    nextTick: (this: void, job: Job) => void;
}

export interface SchedulerOptions extends FrameLimits {
    driver?: FrameDriver;
}

interface ReactiveJob {
    readonly run: Job;
    callback?: Job;
    batch: number;
    attempts: number;
    queued: boolean;
}
interface TickJob { order: number; run: Job }

const reaction = { label: "Reactive update" };
const tick = { label: "Next tick" };

export function createScheduler(clock: Clock, onError?: (this: void, error: Failure) => void, protect: Protect = direct,
    options: SchedulerOptions = {}): Scheduler {
    const frames = createFrameScheduler(options.driver ?? createFrameDriver(clock), options, onError, protect);
    const effects = new WeakMap<Job, ReactiveJob>();
    let callbacks: TickJob[] = [];
    let tickOrder = 0;
    let pending = 0;
    let batch = 0;
    let processing = false;

    function releaseCallbacks() {
        if (pending > 0 || processing || callbacks.length === 0) return;
        const ready = callbacks;
        callbacks = [];
        ready.sort((left, right) => left.order - right.order);
        for (const callback of ready) frames.queue(callback, callback.run, tick);
    }

    function queue(job: Job) {
        let effect = effects.get(job);
        if (!effect) {
            const entry: ReactiveJob = { run, batch: 0, attempts: 0, queued: false };
            function run(this: void) {
                const callback = entry.callback;
                entry.callback = undefined;
                entry.queued = false;
                pending--;
                processing = true;
                entry.attempts++;
                const result = callback ? protect(callback) : undefined;
                processing = false;
                releaseCallbacks();
                if (result) return result.ok ? result.value : result;
            }
            effects.set(job, entry);
            effect = entry;
        }
        if (effect.queued) return;
        if (pending === 0 && !processing) batch++;
        if (effect.batch !== batch) {
            effect.batch = batch;
            effect.attempts = 0;
        }
        if (effect.attempts >= 100) {
            if (effect.attempts === 100) {
                effect.attempts++;
                onError?.(fail("Reactive updates did not settle"));
            }
            return;
        }
        effect.queued = true;
        effect.callback = job;
        pending++;
        frames.queue(effect.run, effect.run, reaction);
    }

    function cancel(job: Job) {
        const effect = effects.get(job);
        effects.delete(job);
        if (!effect?.queued) return;
        effect.queued = false;
        effect.callback = undefined;
        pending--;
        frames.cancel(effect.run);
        releaseCallbacks();
    }

    function after(seconds: number, job: Job) {
        const key = {};
        const timer = clock(seconds, () => { frames.queue(key, job); });
        return () => {
            timer();
            frames.cancel(key);
        };
    }

    function nextTick(job: Job) {
        const callback: TickJob = {
            order: ++tickOrder,
            run: () => {
                if (pending === 0) return job();
                callbacks.push(callback);
            },
        };
        callbacks.push(callback);
        releaseCallbacks();
    }

    return { after, protect, frames, queue, cancel, nextTick };
}

export type RoutineStep = Job | { wait: number };

export function wait(seconds: number): RoutineStep {
    return { wait: seconds };
}

export function createRoutine(scheduler: Scheduler, steps: readonly RoutineStep[]) {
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
            while (run === generation && index < steps.length) {
                const step = steps[index++];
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
