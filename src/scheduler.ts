import { direct, fail, ok, type Failure, type Protect, type Result } from "./result";
import { createFrameDriver, createFrameScheduler, type FrameDriver, type FrameLimits, type FrameScheduler } from "./frame-scheduler";
import { ownedArray, type OwnedReadonlyArray } from "./owned-collections";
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
    /** @internal Queue a reactive task that carries its own queue state. Reactivity uses it to avoid lookups. */
    enqueue: (this: void, task: ReactiveTask) => void;
    /** @internal Drop a queued reactive task. */
    dequeue: (this: void, task: ReactiveTask) => void;
    /** Runs after pending reactive work and the updates it schedules. */
    nextTick: (this: void, job: Job) => void;
    /** @internal Host rule for comparing the readable payload of two computed results. */
    computedEquals: ComputedEquality;
}

export interface SchedulerOptions extends FrameLimits {
    driver?: FrameDriver;
    /** @internal Host rule for comparing the readable payload of two computed results. */
    computedEquals?: ComputedEquality;
}

/**
 * A reactive effect as the queue sees it. The queue state lives on the task, so queueing allocates nothing; only a
 * cascade from inside a running task records a cause for cycle detection.
 */
export type ReactiveTask = [kind: unknown, deps: unknown, tail: unknown,
    execute: (this: void, task: ReactiveTask) => void | Failure, batch: ReactiveBatch | undefined,
    cause: ReactiveCause | undefined, ...payload: unknown[]];
interface ReactiveCause {
    readonly task: ReactiveTask;
    readonly previous: ReactiveCause | undefined;
    readonly attempts: number;
    reported?: true;
}
interface ReactiveBatch {
    readonly order: number;
    pending: number;
    closed?: { next: ReactiveBatch; callback: Job };
}

const flushJob = { lane: "user" as const, label: "Reactive flush", retain: true };

// One protected call reads the running task from here, so tasks pass through protect without a closure each.
let running: ReactiveTask | undefined;

function runCurrent(this: void): void | Failure {
    const task = running as ReactiveTask;
    return task[3](task);
}

function runJob(this: void, task: ReactiveTask): void | Failure {
    return (task[6] as Job)();
}
const sameValue: ComputedEquality = (previous, next) => previous === next;
const tick = { label: "Next tick" };
const timerJob = { label: "Scheduled timer" };
const settleLimit = 100;
const initialBudgetStride = 4;
const maxBudgetStride = 16;

export function createScheduler(clock: Clock, onError?: (this: void, error: Failure) => void, protect: Protect = direct,
    options: SchedulerOptions = {}): Scheduler {
    const frames = createFrameScheduler(options.driver ?? createFrameDriver(clock), options, onError, protect);
    const tasks = new WeakMap<Job, ReactiveTask>();
    const pending = ownedArray<ReactiveTask>();
    let head = 0;
    let flushQueued = false;
    let openBatch: ReactiveBatch = { order: 0, pending: 0 };
    let firstBatch = openBatch;
    let activeTask: ReactiveTask | undefined;
    let activeCause: ReactiveCause | undefined;
    let activeBatch: ReactiveBatch | undefined;

    function report(failure: Failure) {
        if (onError !== undefined) protect(() => onError(failure));
    }

    function releaseCallbacks() {
        while (firstBatch.pending === 0 && firstBatch.closed !== undefined) {
            const closed = firstBatch.closed;
            firstBatch = closed.next;
            frames.queue(closed, closed.callback, tick);
        }
    }

    function runTask(task: ReactiveTask): Failure | undefined {
        const batch = task[4];
        if (batch === undefined) return;
        task[4] = undefined;
        const previousTask = activeTask;
        const previousCause = activeCause;
        const previousBatch = activeBatch;
        activeTask = task;
        activeCause = task[5];
        activeBatch = batch;
        task[5] = undefined;
        const previousRunning = running;
        running = task;
        const result = protect(runCurrent);
        running = previousRunning;
        activeTask = previousTask;
        activeCause = previousCause;
        activeBatch = previousBatch;
        batch.pending--;
        releaseCallbacks();
        if (!result.ok) return result;
        const value = result.value;
        return value === undefined ? undefined : value;
    }

    function flush(): true | void {
        let count = 0;
        let stride = initialBudgetStride;
        let previousBudget = pending.length - head > stride ? frames.remainingMs() : undefined;
        while (head < pending.length) {
            const task = pending[head];
            head++;
            const failure = runTask(task);
            if (failure !== undefined) report(failure);
            count++;
            if (count === stride && head < pending.length) {
                const remaining = frames.remainingMs();
                if (remaining <= 0) {
                    compact();
                    return true;
                }
                // Cheap bindings can still run in groups. Expensive batches need earlier checks.
                if (previousBudget !== undefined) {
                    const spent = previousBudget - remaining;
                    stride = spent > 0 ? Math.max(1, Math.min(maxBudgetStride, Math.floor(remaining * count / spent))) : maxBudgetStride;
                }
                previousBudget = remaining;
                count = 0;
            }
        }
        pending.length = 0;
        head = 0;
        flushQueued = false;
    }

    function compact() {
        const remaining = pending.length - head;
        for (let index = 0; index < remaining; index++) pending[index] = pending[head + index];
        pending.length = remaining;
        head = 0;
    }

    function enqueue(task: ReactiveTask) {
        const batch = activeBatch === undefined ? openBatch : activeBatch;
        const current = task[4];
        if (current !== undefined) {
            // An external invalidation restarts the cause of a task that is already waiting.
            if (activeTask === undefined) task[5] = undefined;
            if (batch.order < current.order) {
                // An older batch now also depends on this already queued task.
                current.pending--;
                task[4] = batch;
                batch.pending++;
            }
            return;
        }
        if (activeTask !== undefined) {
            // Count returns to this task along the causal chain, including across frames.
            if (activeCause === undefined) activeCause = { task: activeTask, previous: undefined, attempts: 1 };
            let previous: ReactiveCause | undefined = activeCause;
            while (previous !== undefined && previous.task !== task) previous = previous.previous;
            const attempts = previous === undefined ? 1 : previous.attempts + 1;
            if (previous !== undefined && previous.attempts >= settleLimit) {
                if (previous.reported !== true) {
                    previous.reported = true;
                    report(fail("Reactive updates did not settle"));
                }
                return;
            }
            task[5] = { task, previous: activeCause, attempts };
        } else task[5] = undefined;
        task[4] = batch;
        batch.pending++;
        pending.push(task);
        if (!flushQueued) {
            flushQueued = true;
            frames.queue(flush, flush, flushJob);
        }
    }

    function dequeue(task: ReactiveTask) {
        const batch = task[4];
        if (batch === undefined) return;
        task[4] = undefined;
        task[5] = undefined;
        batch.pending--;
        releaseCallbacks();
    }

    function taskOf(job: Job): ReactiveTask {
        let task = tasks.get(job);
        if (task === undefined) {
            task = [undefined, undefined, undefined, runJob, undefined, undefined, job];
            tasks.set(job, task);
        }
        return task;
    }

    function queue(job: Job) {
        enqueue(taskOf(job));
    }

    function cancel(job: Job) {
        const task = tasks.get(job);
        if (task === undefined) return;
        tasks.delete(job);
        dequeue(task);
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

    return { after, protect, frames, queue, cancel, enqueue, dequeue, nextTick, computedEquals: options.computedEquals ?? sameValue };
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
