import { direct, fail, ok, type Failure, type Protect, type Result } from "./result";

export type Cancel = (this: void) => void;
export type Job = (this: void) => void | Failure;
export type Clock = (this: void, seconds: number, job: Job) => Cancel;

export interface Scheduler {
    after: Clock;
    protect: Protect;
    queue: (this: void, job: Job) => void;
    nextTick: (this: void, job: Job) => void;
}

export function createScheduler(clock: Clock, onError?: (this: void, error: Failure) => void, protect: Protect = direct): Scheduler {
    const jobs = new Set<Job>();
    let callbacks: Job[] = [];
    let pending = false;

    function flush() {
        let failure: Failure | undefined;
        function run(job: Job) {
            const result = protect(job);
            failure ??= result.ok ? result.value || undefined : result;
        }

        let passes = 0;
        while (jobs.size > 0) {
            if (++passes > 100) {
                jobs.clear();
                failure ??= fail("Reactive updates did not settle within one tick");
                break;
            }
            for (const job of [...jobs]) {
                jobs.delete(job);
                run(job);
            }
        }
        pending = false;
        const afterBatch = callbacks;
        callbacks = [];
        for (const callback of afterBatch) run(callback);
        if (failure) onError?.(failure);
    }

    function requestFlush() {
        if (pending) return;
        pending = true;
        const result = protect(() => clock(0, flush));
        if (!result.ok) {
            pending = false;
            onError?.(result);
        }
    }

    function after(seconds: number, job: Job) {
        return clock(seconds, () => {
            const result = protect(job);
            if (!result.ok) onError?.(result);
            else if (result.value) onError?.(result.value);
        });
    }

    return {
        after,
        protect,
        queue: job => {
            jobs.add(job);
            requestFlush();
        },
        nextTick: job => {
            callbacks.push(job);
            requestFlush();
        },
    };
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
