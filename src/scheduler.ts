import { fail, ok, type Failure, type Result } from "./result";

export type Cancel = (this: void) => void;
export type Job = (this: void) => void | Failure;
export type Clock = (this: void, seconds: number, job: Job) => Cancel;

export interface Scheduler {
    after: Clock;
    queue: (this: void, job: Job) => void;
    nextTick: (this: void, job: Job) => void;
}

export function createScheduler(clock: Clock, onError?: (this: void, error: Failure) => void): Scheduler {
    const jobs = new Set<Job>();
    let callbacks: Job[] = [];
    let pending = false;

    function flush() {
        let failure: Failure | undefined;
        function run(job: Job) {
            try {
                const result = job();
                if (result) failure ??= result;
            } catch (error) {
                failure ??= fail(String(error));
            }
        }

        try {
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
        } finally {
            pending = false;
        }
        const afterBatch = callbacks;
        callbacks = [];
        for (const callback of afterBatch) run(callback);
        if (failure) onError?.(failure);
    }

    function requestFlush() {
        if (pending) return;
        pending = true;
        try {
            clock(0, flush);
        } catch (error) {
            pending = false;
            onError?.(fail(String(error)));
        }
    }

    function after(seconds: number, job: Job) {
        return clock(seconds, () => {
            try {
                const result = job();
                if (result) onError?.(result);
            } catch (error) {
                onError?.(fail(String(error)));
            }
        });
    }

    return {
        after,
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

        try {
            return advance() ?? ok(undefined);
        } catch (error) {
            cancel();
            return fail(String(error));
        }
    }

    return { start, cancel };
}
