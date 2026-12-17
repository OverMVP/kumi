import { devWork } from "./dev-work";
import { direct, fail, ok, type Failure, type Protect, type Result } from "./result";
import { devBuild } from "./dev-build";
import { createFrameDriver, createFrameScheduler, type FrameDriver, type FrameLimits, type FrameScheduler } from "./frame-scheduler";
import type { OwnedReadonlyArray } from "./owned-collections";
import type { ComputedEquality } from "./reactivity";
import type { SchedulingPolicy } from "./scheduling";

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
    nextTick: (this: void, job: Job, label?: string) => void;
    /** @internal Host rule for comparing the readable payload of two computed results. */
    computedEquals: ComputedEquality;
}

export interface SchedulerOptions extends FrameLimits {
    /** Policy inherited by root scopes of a nested runtime. */
    scheduling?: SchedulingPolicy;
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
    task: ReactiveTask | undefined;
    previous: ReactiveCause | undefined;
    attempts: number;
    owners: number;
    reported?: true;
}
interface ReactiveBatch {
    readonly order: number;
    pending: number;
    closed?: { next: ReactiveBatch; callback: Job; label: string };
}

const flushJob = { lane: "user" as const, label: "Reactive flush", retain: true, startup: true };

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
const timerJob = { label: "Scheduled timer" };
const settleLimit = 100;
const maxCachedCauses = 128;
const initialBudgetStride = 4;
const maxBudgetStride = 16;

export function createScheduler(clock: Clock, onError?: (this: void, error: Failure) => void, protect: Protect = direct,
    options: SchedulerOptions = {}): Scheduler {
    const frames = createFrameScheduler(options.driver ?? createFrameDriver(clock), options, onError, protect);
    const tasks = new WeakMap<Job, ReactiveTask>();
    // Keep sparse slots so yielding never shifts an unbounded queue after the frame budget is spent.
    const pending: Record<number, ReactiveTask | undefined> = {};
    let head = 0;
    let tail = 0;
    let flushQueued = false;
    let openBatch: ReactiveBatch = { order: 0, pending: 0 };
    let firstBatch = openBatch;
    let activeTask: ReactiveTask | undefined;
    let activeCause: ReactiveCause | undefined;
    let activeBatch: ReactiveBatch | undefined;
    let freeCause: ReactiveCause | undefined;
    let cachedCauses = 0;

    // A queued task transfers ownership to runTask. Each child also holds its parent across frame yields.
    function acquireCause(task: ReactiveTask, previous: ReactiveCause | undefined, attempts: number): ReactiveCause {
        if (previous !== undefined) previous.owners++;
        const cause = freeCause;
        if (cause === undefined) return { task, previous, attempts, owners: 1 };
        freeCause = cause.previous;
        cachedCauses--;
        cause.task = task;
        cause.previous = previous;
        cause.attempts = attempts;
        cause.owners = 1;
        cause.reported = undefined;
        return cause;
    }

    function releaseCause(cause: ReactiveCause | undefined) {
        while (cause !== undefined) {
            cause.owners--;
            if (cause.owners !== 0) return;
            const parent: ReactiveCause | undefined = cause.previous;
            if (cachedCauses < maxCachedCauses) {
                cause.task = undefined;
                cause.previous = freeCause;
                freeCause = cause;
                cachedCauses++;
            }
            cause = parent;
        }
    }

    function report(failure: Failure) {
        if (onError !== undefined) protect(() => onError(failure));
    }

    function releaseCallbacks() {
        while (firstBatch.pending === 0 && firstBatch.closed !== undefined) {
            const closed = firstBatch.closed;
            firstBatch = closed.next;
            frames.queue(closed, closed.callback, closed);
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
        if (devBuild) devWork()?.take(task);
        const result = protect(runCurrent);
        if (devBuild) devWork()?.leave();
        running = previousRunning;
        if (activeCause !== undefined) releaseCause(activeCause);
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
        const from = head;
        const driver = options.driver;
        let count = 0;
        let stride = initialBudgetStride;
        let previousBudget = tail - head > stride ? frames.remainingMs() : undefined;
        while (head < tail) {
            const task = pending[head] as ReactiveTask;
            pending[head] = undefined;
            head++;
            const failure = runTask(task);
            if (failure !== undefined) report(failure);
            count++;
            if (count === stride && head < tail) {
                const remaining = frames.remainingMs();
                if (remaining <= 0) {
                    if (devBuild) {
                        if (driver?.onJob !== undefined) driver.reactiveSteps = head - from;
                    }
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
        if (devBuild) {
            if (driver?.onJob !== undefined) driver.reactiveSteps = head - from;
        }
        head = 0;
        tail = 0;
        flushQueued = false;
    }

    function enqueue(task: ReactiveTask) {
        const batch = activeBatch === undefined ? openBatch : activeBatch;
        const current = task[4];
        if (current !== undefined) {
            // An external invalidation restarts the cause of a task that is already waiting.
            if (activeTask === undefined && task[5] !== undefined) {
                releaseCause(task[5]);
                task[5] = undefined;
            }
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
            if (activeCause === undefined) activeCause = acquireCause(activeTask, undefined, 1);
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
            task[5] = acquireCause(task, activeCause, attempts);
        } else task[5] = undefined;
        task[4] = batch;
        batch.pending++;
        pending[tail] = task;
        if (devBuild) devWork()?.queue(task);
        tail++;
        if (!flushQueued) {
            flushQueued = true;
            frames.queue(flush, flush, flushJob);
        }
    }

    function dequeue(task: ReactiveTask) {
        if (devBuild) devWork()?.cancel(task);
        const batch = task[4];
        if (batch === undefined) return;
        task[4] = undefined;
        if (task[5] !== undefined) releaseCause(task[5]);
        task[5] = undefined;
        batch.pending--;
        // Retiring a view before its first draw can leave only cancelled tasks.
        // Trim from the tail so each vacant slot is visited once, without shifting live work.
        if (head === 0) {
            while (tail > head && pending[tail - 1]![4] === undefined) {
                tail--;
                pending[tail] = undefined;
            }
            if (tail === 0 && flushQueued) {
                flushQueued = false;
                frames.cancel(flush);
            }
        }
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

    function nextTick(job: Job, label = "Next tick") {
        const closed = openBatch;
        openBatch = { order: closed.order + 1, pending: 0 };
        closed.closed = { next: openBatch, callback: job, label };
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
