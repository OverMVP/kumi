import { devBuild } from "./dev-build";
import { devWork } from "./dev-work";
import { direct, fail, ok, type Failure, type Protect, type Result } from "./result";
import type { RuntimeScope } from "./runtime";
import type { FrameWork, SchedulingPolicy } from "./scheduling";
import { ownedMap, type OwnedMap } from "./owned-collections";
import type { StartupFrames } from "./startup";
import type { Cancel, Clock } from "./scheduler";

export type FrameLane = "user" | "normal" | "idle";
export type FrameKey = string | number | boolean | object;
export type FrameJob = (this: void) => void | boolean | Failure;
export type FrameStep = (this: void) => number | undefined;

export interface FrameJobOptions {
    /** Allow retained, incremental preparation to use spare login time after visible work. */
    warmup?: boolean;
    lane?: FrameLane;
    label?: string;
    /** Policy for this kind of recurring work. */
    work?: FrameWork;
    /** @internal Timestamp of the oldest unprocessed item, including across continuations. */
    pending?: { since?: number };
    /** @internal Scoped jobs inherit their owner's policy. */
    scheduling?: SchedulingPolicy;
    /** @internal Keep the key's entry after it runs, so a job queued again and again allocates nothing. */
    retain?: boolean;
}

export interface ScopedFrameJob {
    /** @internal Clock and deadline of the scheduler that runs this callback. */
    readonly scheduler?: FrameScheduler;
    schedule(this: void): void;
    cancel(this: void): void;
    queued(this: void): FrameLane | undefined;
}

/** Reuse one scheduler entry for a recurring job. Disposal releases the key, even between runs. */
export function createFrameJob(this: void, scope: RuntimeScope, run: FrameJob,
    options?: Pick<FrameJobOptions, "label" | "lane" | "work" | "pending" | "warmup">): Result<ScopedFrameJob> {
    const key = {};
    // Queue preparation on the host so a nested view cannot spend the shared
    // deadline before sibling views have painted or bypass the host combat check.
    const shared = options?.warmup === true || (options?.work !== undefined && scope.scheduling !== undefined);
    const scheduler = shared ? scope.frameJobs.batchHost ?? scope.frameJobs : scope.frameJobs;
    const job = {
        label: options?.label, lane: options?.lane, work: options?.work, pending: options?.pending,
        scheduling: scope.scheduling, retain: true, warmup: options?.warmup,
    };
    const cancel = () => scheduler.cancel(key);
    const cleanup = scope.onDispose(cancel);
    if (!cleanup.ok) return cleanup;
    return ok({
        scheduler,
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
    /** @internal Nested views can submit policy-controlled data work to the host without moving UI writes. */
    readonly batchHost?: FrameScheduler;
    /** @internal Queue entries visited in the latest reactive slice, for the driver's job observer. */
    reactiveSteps?: number;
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
    /** @internal The host shares its budget across sibling data queues. */
    readonly batchHost?: FrameScheduler;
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

// Only opted-in jobs add fields beyond the eight original queue links and values.
interface Entry {
    owner?: FairShare;
    targetMs?: number;
    pending?: FrameJobOptions["pending"];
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

interface FairShare {
    readonly weight: number;
    scan: number;
    pass: number;
    spent: number;
}

function laneFor(options?: FrameJobOptions): FrameLane {
    const priority = options?.work?.priority;
    if (priority === "urgent") return "user";
    if (priority === "background") return "idle";
    return priority ?? options?.lane ?? "normal";
}

const running = 0;
const idle = -1;
const startupPaintBudgetMs = 500;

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
    // Visible jobs and child bridges take precedence over incremental warmup.
    const retained = new Map<FrameKey, boolean | StartupFrames | "warmup">();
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
    let sliceEnd: number | undefined;
    let owners: OwnedMap<SchedulingPolicy, FairShare> | undefined;
    let scan = 0;
    let pass = 0;
    let previousCutoff = 0;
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
        const end = sliceEnd ?? deadline;
        const own = end === undefined ? budget() : end - now();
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

    function assignOwner(entry: Entry, policy: SchedulingPolicy, options: FrameJobOptions) {
        owners ??= ownedMap<SchedulingPolicy, FairShare>();
        let owner = owners.get(policy);
        if (owner === undefined) {
            const weight = policy.weight;
            owner = { weight: weight !== undefined && weight > 0 ? weight : 1, scan: 0, pass: 0, spent: 0 };
            owners.set(policy, owner);
        }
        entry.owner = owner;
        entry.targetMs = options.work?.targetMs;
        entry.pending = options.pending;
    }

    function desiredFinish(entry: Entry) {
        return entry.targetMs === undefined ? Infinity : (entry.pending?.since ?? entry.queuedAt) + entry.targetMs;
    }

    // A missed turn takes precedence over new work. Otherwise choose the earliest
    // desired finish time. Only compare opted-in peers, leaving ordinary jobs in FIFO order.
    function choose(first: Entry, cutoff: number) {
        if (first.owner === undefined || first.next === undefined || first.next.order > cutoff) return first;
        let best = first;
        let dueAt = desiredFinish(first);
        let total = 0;
        let spent = 0;
        scan++;
        for (let item: Entry | undefined = first; item !== undefined && item.order <= cutoff; item = item.next) {
            const owner = item.owner;
            if (owner === undefined) continue;
            if (owner.scan !== scan) {
                owner.scan = scan;
                if (owner.pass !== pass) {
                    owner.pass = pass;
                    owner.spent = 0;
                }
                total += owner.weight;
                spent += owner.spent;
            }
            const due = desiredFinish(item);
            if (best.order > previousCutoff && due < dueAt) {
                dueAt = due;
                best = item;
            }
        }
        const selected = best.owner!;
        if (selected.weight < total) {
            const time = now();
            const available = remainingMs();
            const slice = (available + spent) * selected.weight / total - selected.spent;
            sliceEnd = time + Math.max(0, Math.min(available, slice));
        }
        return best;
    }

    function ready(lane: FrameLane, cutoff: number, time: number, waitForIdle: boolean, unlimited: boolean) {
        const queue = queues[lane];
        while (queue.head && queue.head.order <= cutoff) {
            const entry = unlimited || lane === "idle" || queue.head.owner === undefined
                ? queue.head : choose(queue.head, cutoff);
            remove(entry);
            if (lane !== "idle" || !waitForIdle || time - entry.queuedAt >= idleWait) return entry;
            append(entry);
        }
    }

    function runEntry(entry: Entry) {
        entry.order = running;
        const observe = driver.onJob;
        const started = observe === undefined ? 0 : now();
        if (devBuild) devWork()?.take(entry);
        const result = protect(entry.run);
        if (devBuild) {
            if (result.ok && result.value === true && byKey.get(entry.key) === entry) devWork()?.queue(entry);
            devWork()?.leave();
        }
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

    function runFrame(unlimited: boolean) {
        busy = true;
        pass++;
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
                entry = ready(lanes[index], cutoff, time, waitForIdle, unlimited);
                if (!entry) continue;
                // Carry the turn across budget boundaries, including a frame spent on one slow job.
                nextLane = (index + 1) % lanes.length;
                break;
            }
            if (!entry) break;
            count++;
            if (sliceEnd === undefined) runEntry(entry);
            else {
                const start = now();
                runEntry(entry);
                entry.owner!.spent += now() - start;
                sliceEnd = undefined;
            }
        }
        previousCutoff = cutoff;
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
                jobs.push({ key: entry.key, lane, label: entry.label, waitedMs: time - (entry.pending?.since ?? entry.queuedAt) });
            }
        }
        return { jobs, last: snapshotStatistics(last), current: snapshotStatistics(current) };
    }

    function queue(key: FrameKey, run: FrameJob, options?: FrameJobOptions) {
        const lane = laneFor(options);
        const pending = byKey.get(key);
        if (pending !== undefined && pending.order === idle) {
            // A retained entry between runs queues again in place.
            pending.run = run;
            pending.lane = lane;
            pending.label = options?.label ?? pending.label;
            pending.queuedAt = now();
            if (devBuild) devWork()?.queue(pending);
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
            if (options?.scheduling !== undefined) assignOwner(entry, options.scheduling, options);
            // A job queued while its previous entry runs replaces that entry, which then finishes uncounted.
            if (pending === undefined) live++;
            byKey.set(key, entry);
            if (devBuild) devWork()?.queue(entry);
            if (options?.retain === true) {
                const internal = options as FrameJobOptions & { startup?: true | StartupFrames };
                retained.set(key, internal.startup ?? (options.warmup === true ? "warmup" : false));
            }
            append(entry);
        }
        wake();
    }

    function cancel(key: FrameKey) {
        const entry = byKey.get(key);
        if (!entry) return;
        if (devBuild) devWork()?.cancel(entry);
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

    let painting = false;
    function hasPaint() {
        if (busy || live === 0) return false;
        return nextPaint(queues.user, serial) !== undefined || nextPaint(queues.normal, serial) !== undefined || nextWarmup() !== undefined;
    }

    function nextWarmup() {
        if (driver.batchHost !== undefined || fighting()) return;
        for (const lane of lanes) {
            for (let entry = queues[lane].head; entry !== undefined; entry = entry.next) {
                if (retained.get(entry.key) === "warmup") return entry;
            }
        }
    }

    function nextPaint(queue: Queue, cutoff: number) {
        for (let entry = queue.head; entry !== undefined && entry.order <= cutoff; entry = entry.next) {
            const target = retained.get(entry.key);
            if (target === true || (typeof target === "object" && target.hasPaint())) return entry;
        }
    }

    // A view can enqueue another layout or invalidate its owner. Respect the
    // parent's deadline and bound turns even when the frame clock is frozen.
    function paint() {
        if (!hasPaint()) return;
        if (cancelDriver !== undefined) stopWake();
        const started = now();
        deadline = started + startupPaintBudgetMs;
        busy = painting = true;
        let count = 0;
        let passes = 0;
        while (passes < 8 && count < 512 && remainingMs() > 0) {
            const cutoff = serial;
            const before = count;
            while (count < 512 && remainingMs() > 0) {
                const entry = nextPaint(queues.user, cutoff) ?? nextPaint(queues.normal, cutoff);
                if (entry === undefined) break;
                remove(entry);
                count++;
                runEntry(entry);
            }
            if (count !== before) {
                passes++;
                continue;
            }
            // Only explicitly opted-in steps may run here. Process any resulting mount/layout
            // before starting another step. A frozen clock is still bounded by the job limit.
            const warm = nextWarmup();
            if (warm === undefined) break;
            remove(warm);
            count++;
            runEntry(warm);
            passes = 0;
        }
        busy = painting = false;
        deadline = undefined;
        current.ran += count;
        current.worstMs = Math.max(current.worstMs, now() - started);
        wake();
    }

    const frames: StartupFrames = {
        batchHost: driver.batchHost,
        nowMs: driver.nowMs, queue, cancel, remainingMs, queued, combatChanged: wake, step, inspect, measure,
        hasPaint, painting: () => painting, paint,
    };
    return frames;
}
