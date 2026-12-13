import { direct, fail, ok, type Failure, type Protect, type Result } from "./result";
import type { RuntimeScope } from "./runtime";
import type { Cancel, Clock } from "./scheduler";

export type FrameLane = "user" | "normal" | "idle";
export type FrameKey = string | number | boolean | object;
export type FrameJob = (this: void) => void | boolean | Failure;
export type FrameStep = (this: void) => number | undefined;

export interface FrameJobOptions {
    lane?: FrameLane;
    label?: string;
    /** @internal Keep the key's entry after it runs, so a job queued again and again allocates nothing. */
    retain?: boolean;
}

export interface ScopedFrameJob {
    schedule(this: void): void;
    cancel(this: void): void;
    queued(this: void): FrameLane | undefined;
}

/** Reuse one scheduler entry for a recurring job. Disposal releases the key, even between runs. */
export function createFrameJob(this: void, scope: RuntimeScope, run: FrameJob,
    options?: Pick<FrameJobOptions, "label" | "lane">): Result<ScopedFrameJob> {
    const key = {};
    const scheduler = scope.frameJobs;
    const job = { label: options?.label, lane: options?.lane, retain: true };
    const cancel = () => scheduler.cancel(key);
    const cleanup = scope.onDispose(cancel);
    if (!cleanup.ok) return cleanup;
    return ok({
        schedule: () => { if (scope.isActive()) scheduler.queue(key, run, job); },
        cancel,
        queued: () => scheduler.queued(key),
    });
}

export interface FrameTiming {
    nowMs?: (this: void) => number;
    inCombat?: (this: void) => boolean;
    remainingMs?: (this: void) => number;
    /** Diagnostics: called after each job with its label and how long it ran (only when set; costs a clock read). */
    onJob?: (this: void, label: string, elapsedMs: number) => void;
    /** Diagnostics: wraps measured synchronous work, such as mounting a module view, for example to sample memory. */
    measure?<Value>(this: void, label: string, run: (this: void) => Value): Value;
}

export interface FrameDriver extends FrameTiming {
    start(this: void, step: FrameStep, delaySeconds: number): Cancel;
    /**
     * Keep stepping this long after the last job before stopping, so the next burst of work reuses the running
     * driver instead of starting it again. An idle step only reads the clock. Needs `nowMs`.
     */
    readonly keepAliveMs?: number;
}

export interface FrameLimits {
    maxJobs?: number;
    budgetMs?: number;
    combatBudgetMs?: number;
    idleWaitMs?: number;
}

export interface FrameScheduler {
    /** @internal Frame clock for animations, when supplied by the driver. */
    readonly nowMs?: FrameTiming["nowMs"];
    queue(this: void, key: FrameKey, run: FrameJob, options?: FrameJobOptions): void;
    cancel(this: void, key: FrameKey): void;
    queued(this: void, key: FrameKey): FrameLane | undefined;
    remainingMs(this: void): number;
    combatChanged(this: void): void;
    /** @internal Include synchronous runtime work in the driver's diagnostics. */
    measure?<Value>(this: void, label: string, run: (this: void) => Value): Value;
    /** @internal Runs an explicit diagnostic frame. Nested calls do not dispatch. */
    step(this: void, unlimited?: boolean): number;
    /** @internal Inspect queued work and counters without scheduling anything. */
    inspect(this: void): FrameDiagnostics;
}

// Eight fields fill one Lua hash part of eight nodes.
interface Entry {
    key: FrameKey;
    run: FrameJob;
    lane: FrameLane;
    label: string;
    queuedAt: number;
    /** Queue position while queued, `running` while it runs, `idle` for a retained entry between runs. */
    order: number;
    previous: Entry | undefined;
    next: Entry | undefined;
}

const running = 0;
const idle = -1;

interface Queue { head?: Entry; tail?: Entry }
const lanes: readonly FrameLane[] = ["user", "normal", "idle"];
const rank: Record<FrameLane, number> = { user: 1, normal: 2, idle: 3 };

interface FrameStatistics { ran: number; batched: number; sliced: number; deferred: number; worstMs: number }
interface FrameDiagnostics {
    readonly jobs: readonly { key: FrameKey; lane: FrameLane; label: string; waitedMs: number }[];
    readonly last: Readonly<FrameStatistics>;
    readonly current: Readonly<FrameStatistics>;
}

function statistics(): FrameStatistics { return { ran: 0, batched: 0, sliced: 0, deferred: 0, worstMs: 0 }; }

function snapshotStatistics(stats: FrameStatistics): FrameStatistics {
    const { ran, batched, sliced, deferred, worstMs } = stats;
    return { ran, batched, sliced, deferred, worstMs };
}

function nonnegative(value: number | undefined, fallback: number) {
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : fallback;
}

export function createFrameDriver(clock: Clock, timing: FrameTiming = {}): FrameDriver {
    return {
        nowMs: timing.nowMs,
        inCombat: timing.inCombat,
        remainingMs: timing.remainingMs,
        onJob: timing.onJob,
        start(step, delaySeconds) {
            let timer: Cancel | undefined;
            let active = true;
            function advance() {
                timer = undefined;
                if (!active) return;
                const delay = step();
                if (active && delay !== undefined) timer = clock(delay, advance);
            }
            timer = clock(delaySeconds, advance);
            return () => {
                active = false;
                timer?.();
            };
        },
    };
}

export function createFrameScheduler(
    driver: FrameDriver,
    limits: FrameLimits = {},
    onError?: (this: void, failure: Failure, label: string) => void,
    protect: Protect = direct,
): FrameScheduler {
    const queues: Record<FrameLane, Queue> = { user: {}, normal: {}, idle: {} };
    const byKey = new Map<FrameKey, Entry>();
    // Keys whose entries stay in byKey between runs, and how many entries are queued or running.
    const retained = new Set<FrameKey>();
    let live = 0;
    const now = driver.nowMs ?? (() => 0);
    const maxJobs = Math.max(1, Math.floor(nonnegative(limits.maxJobs, 6)));
    const normalBudget = nonnegative(limits.budgetMs, 4);
    const combatBudget = nonnegative(limits.combatBudgetMs, 2);
    const idleWait = nonnegative(limits.idleWaitMs, 5000);
    const keepAlive = driver.nowMs === undefined ? 0 : nonnegative(driver.keepAliveMs, 0);
    let lastWorkAt = 0;
    let serial = 0;
    let cancelDriver: Cancel | undefined;
    let due: number | undefined;
    let busy = false;
    let deadline: number | undefined;
    let nextLane = 0;
    let generation = 0;
    // The step handed to the driver. A new one is made only when an active driver is replaced, so a stale driver
    // callback stays inert while an ordinary restart after an idle period allocates nothing.
    let driveStep: FrameStep | undefined;
    let stepGeneration = -1;
    let startDelay = 0;
    let secondStart = now();
    let current = statistics();
    let last = statistics();
    let drive: FrameStep;

    function report(failure: Failure, label: string) {
        // A broken error observer cannot leave the queue in its running state.
        if (onError !== undefined) protect(() => onError(failure, label));
    }

    function fighting() { return driver.inCombat?.() === true; }

    function budget() { return fighting() ? combatBudget : normalBudget; }

    function append(entry: Entry) {
        const queue = queues[entry.lane];
        entry.order = ++serial;
        entry.previous = queue.tail;
        entry.next = undefined;
        if (queue.tail) queue.tail.next = entry;
        else queue.head = entry;
        queue.tail = entry;
    }

    function remove(entry: Entry) {
        const queue = queues[entry.lane];
        if (entry.previous) entry.previous.next = entry.next;
        else queue.head = entry.next;
        if (entry.next) entry.next.previous = entry.previous;
        else queue.tail = entry.previous;
        entry.previous = entry.next = undefined;
    }

    /** An entry that left the queue for good: keep a retained one for its next run. */
    function finish(entry: Entry) {
        live--;
        if (retained.has(entry.key)) entry.order = idle;
        else byKey.delete(entry.key);
    }

    function idleDelayMs() {
        let entry = queues.idle.head;
        if (!entry) return undefined;
        if (!driver.nowMs || !fighting()) return 0;
        let earliest = entry.queuedAt;
        while (entry.next) {
            entry = entry.next;
            earliest = Math.min(earliest, entry.queuedAt);
        }
        return Math.max(0, earliest + idleWait - now());
    }

    function delayMs() {
        if (queues.user.head || queues.normal.head) return 0;
        return idleDelayMs();
    }

    function stopWake() {
        generation++;
        cancelDriver?.();
        cancelDriver = due = undefined;
    }

    function startDriver(this: void): void {
        cancelDriver = driver.start(driveStep as FrameStep, startDelay);
    }

    function wake() {
        if (busy) return;
        const delay = delayMs();
        if (delay === undefined) {
            nextLane = 0;
            // A kept-alive driver stops on its own once the idle window passes.
            if (cancelDriver !== undefined && keepAlive === 0) stopWake();
            return;
        }
        const startAt = now() + delay;
        if (due !== undefined && due <= startAt) return;
        if (cancelDriver !== undefined) stopWake();
        if (stepGeneration !== generation) {
            const request = generation;
            stepGeneration = request;
            driveStep = () => {
                if (request === generation) return drive();
            };
        }
        startDelay = delay / 1000;
        const result = protect(startDriver);
        if (!result.ok) {
            cancelDriver = due = undefined;
            report(result, "Frame scheduler");
            return;
        }
        due = startAt;
    }

    function remainingMs() {
        const own = deadline === undefined ? budget() : deadline - now();
        const parent = driver.remainingMs?.();
        const available = parent !== undefined && (parent < own || Number.isNaN(parent)) ? parent : own;
        return available <= 0 ? 0 : available;
    }

    function roll(time: number) {
        if (time - secondStart < 1000) return;
        // Swap the two counters instead of allocating one each second; inspect() returns copies.
        const finished = current;
        current = last;
        last = finished;
        current.ran = 0;
        current.batched = 0;
        current.sliced = 0;
        current.deferred = 0;
        current.worstMs = 0;
        secondStart = time;
    }

    function ready(lane: FrameLane, cutoff: number, time: number, waitForIdle: boolean) {
        const queue = queues[lane];
        while (queue.head && queue.head.order <= cutoff) {
            const entry = queue.head;
            remove(entry);
            if (lane !== "idle" || !waitForIdle || time - entry.queuedAt >= idleWait) return entry;
            append(entry);
        }
    }

    function runFrame(unlimited: boolean) {
        busy = true;
        const time = now();
        const inCombat = fighting();
        roll(time);
        deadline = unlimited ? Infinity : time + (inCombat ? combatBudget : normalBudget);
        const cutoff = serial;
        let count = 0;
        const waitForIdle = !unlimited && driver.nowMs !== undefined && inCombat;
        while (unlimited || count < maxJobs && (count === 0 || remainingMs() > 0)) {
            let entry: Entry | undefined;
            for (let offset = 0; offset < lanes.length; offset++) {
                const index = (nextLane + offset) % lanes.length;
                entry = ready(lanes[index], cutoff, time, waitForIdle);
                if (!entry) continue;
                // Carry the turn across budget boundaries, including a frame spent on one slow job.
                nextLane = (index + 1) % lanes.length;
                break;
            }
            if (!entry) break;
            count++;
            entry.order = running;
            const observe = driver.onJob;
            const started = observe === undefined ? 0 : now();
            const result = protect(entry.run);
            if (byKey.get(entry.key) === entry) {
                if (result.ok && result.value === true) {
                    current.sliced++;
                    append(entry);
                } else finish(entry);
            } else if (entry.order === running) entry.order = idle;
            const failure = result.ok ? result.value : result;
            if (typeof failure === "object") report(failure, entry.label);
            if (observe !== undefined) emitTiming(observe, entry.label, started);
        }
        deadline = undefined;
        busy = false;
        if (count > 0) lastWorkAt = time;
        current.ran += count;
        current.worstMs = Math.max(current.worstMs, now() - time);
        if (live > 0) current.deferred++;
        else nextLane = 0;
    }

    drive = () => {
        if (busy) return;
        if (live === 0 && keepAlive > 0) {
            // Nothing queued: tick idle through the window so the next burst finds the driver running.
            const time = now();
            if (time - lastWorkAt < keepAlive) {
                due = time;
                return 0;
            }
            cancelDriver = due = undefined;
            return;
        }
        runFrame(false);
        const delay = delayMs();
        if (delay === undefined) {
            if (keepAlive > 0) {
                due = now();
                return 0;
            }
            cancelDriver = due = undefined;
            return;
        }
        due = now() + delay;
        return delay / 1000;
    };

    function step(unlimited = false) {
        if (busy) return 0;
        if (cancelDriver !== undefined) stopWake();
        else due = undefined;
        runFrame(unlimited);
        wake();
        return live;
    }

    function inspect(): FrameDiagnostics {
        const time = now();
        roll(time);
        const jobs: FrameDiagnostics["jobs"][number][] = [];
        for (const lane of lanes) {
            for (let entry = queues[lane].head; entry; entry = entry.next) {
                jobs.push({ key: entry.key, lane, label: entry.label, waitedMs: time - entry.queuedAt });
            }
        }
        return { jobs, last: snapshotStatistics(last), current: snapshotStatistics(current) };
    }

    function queue(key: FrameKey, run: FrameJob, options?: FrameJobOptions) {
        const lane = options?.lane ?? "normal";
        const pending = byKey.get(key);
        if (pending !== undefined && pending.order === idle) {
            // A retained entry between runs queues again in place.
            pending.run = run;
            pending.lane = lane;
            pending.label = options?.label ?? pending.label;
            pending.queuedAt = now();
            live++;
            append(pending);
        } else if (pending !== undefined && pending.order !== running) {
            roll(now());
            current.batched++;
            pending.run = run;
            pending.label = options?.label ?? pending.label;
            if (rank[lane] < rank[pending.lane]) {
                remove(pending);
                pending.lane = lane;
                append(pending);
            }
        } else {
            const entry: Entry = {
                key, run, lane, label: options?.label ?? "Frame job", queuedAt: now(), order: 0, previous: undefined, next: undefined,
            };
            // A job queued while its previous entry runs replaces that entry, which then finishes uncounted.
            if (pending === undefined) live++;
            byKey.set(key, entry);
            if (options?.retain === true) retained.add(key);
            append(entry);
        }
        wake();
    }

    function cancel(key: FrameKey) {
        const entry = byKey.get(key);
        if (!entry) return;
        byKey.delete(key);
        retained.delete(key);
        if (entry.order === idle) return;
        live--;
        if (entry.order !== running) remove(entry);
        wake();
    }

    function emitTiming(observe: NonNullable<FrameTiming["onJob"]>, label: string, started: number) {
        const measured = protect(() => observe(label, now() - started));
        if (!measured.ok) report(fail("Frame job diagnostics: " + measured.reason), label);
    }

    function measure<Value>(this: void, label: string, run: (this: void) => Value): Value {
        const observe = driver.onJob;
        const wrap = driver.measure;
        if (observe === undefined) return wrap === undefined ? run() : wrap(label, run);
        const started = now();
        const value = wrap === undefined ? run() : wrap(label, run);
        emitTiming(observe, label, started);
        return value;
    }

    function queued(this: void, key: FrameKey): FrameLane | undefined {
        const entry = byKey.get(key);
        if (entry === undefined || entry.order === idle) return undefined;
        return entry.lane;
    }

    return { nowMs: driver.nowMs, queue, cancel, remainingMs, queued, combatChanged: wake, step, inspect, measure };
}
