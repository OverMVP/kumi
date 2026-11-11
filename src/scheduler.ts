export type Cancel = (this: void) => void;
export type Job = (this: void) => void;
export type Clock = (this: void, seconds: number, job: Job) => Cancel;

export interface Scheduler {
    after: Clock;
    queue: (this: void, job: Job) => void;
    nextTick: (this: void, job: Job) => void;
}

export function createScheduler(clock: Clock): Scheduler {
    const jobs = new Set<Job>();
    let callbacks: Job[] = [];
    let pending = false;

    function flush() {
        let failure: { error: unknown } | undefined;
        function run(job: Job) {
            try {
                job();
            } catch (error) {
                failure ??= { error };
            }
        }

        try {
            let passes = 0;
            while (jobs.size > 0) {
                if (++passes > 100) {
                    jobs.clear();
                    failure ??= { error: new Error("Reactive updates did not settle within one tick") };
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
        if (failure) throw failure.error;
    }

    function requestFlush() {
        if (pending) return;
        pending = true;
        clock(0, flush);
    }

    return {
        after: clock,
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

    function start() {
        cancel();
        const run = generation;
        let index = 0;

        function advance() {
            if (run !== generation) return;
            cancelWait = undefined;
            while (run === generation && index < steps.length) {
                const step = steps[index++];
                if (typeof step === "function") {
                    step();
                } else {
                    cancelWait = scheduler.after(step.wait, advance);
                    return;
                }
            }
        }

        advance();
    }

    return { start, cancel };
}
