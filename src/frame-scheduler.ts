import { direct, type Failure, type Protect } from "./result";
import type { Cancel, Clock } from "./scheduler";

export type FrameLane = "user" | "normal" | "idle";
export type FrameKey = string | number | object;
export type FrameJob = (this: void) => void | boolean | Failure;
export type FrameStep = (this: void) => number | undefined;

export interface FrameJobOptions {
    lane?: FrameLane;
    label?: string;
}

export interface FrameTiming {
    nowMs?: (this: void) => number;
    inCombat?: (this: void) => boolean;
    remainingMs?: (this: void) => number;
}

export interface FrameDriver extends FrameTiming {
    start(this: void, step: FrameStep, delaySeconds: number): Cancel;
}

export interface FrameLimits {
    maxJobs?: number;
    budgetMs?: number;
    combatBudgetMs?: number;
    idleWaitMs?: number;
}

export interface FrameScheduler {
    queue(this: void, key: FrameKey, run: FrameJob, options?: FrameJobOptions): void;
    cancel(this: void, key: FrameKey): void;
    queued(this: void, key: FrameKey): FrameLane | undefined;
    remainingMs(this: void): number;
    combatChanged(this: void): void;
}

interface Entry {
    key: FrameKey;
    run: FrameJob;
    lane: FrameLane;
    label: string;
    queuedAt: number;
    order: number;
    previous?: Entry;
    next?: Entry;
    running: boolean;
}

interface Queue { head?: Entry; tail?: Entry }
const lanes: readonly FrameLane[] = ["user", "normal", "idle"];
const rank: Record<FrameLane, number> = { user: 1, normal: 2, idle: 3 };

function nonnegative(value: number | undefined, fallback: number) {
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : fallback;
}

export function createFrameDriver(clock: Clock, timing: FrameTiming = {}): FrameDriver {
    return {
        nowMs: timing.nowMs,
        inCombat: timing.inCombat,
        remainingMs: timing.remainingMs,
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
    const now = driver.nowMs ?? (() => 0);
    const maxJobs = Math.max(1, Math.floor(nonnegative(limits.maxJobs, 6)));
    const normalBudget = nonnegative(limits.budgetMs, 4);
    const combatBudget = nonnegative(limits.combatBudgetMs, 2);
    const idleWait = nonnegative(limits.idleWaitMs, 5000);
    let serial = 0;
    let cancelDriver: Cancel | undefined;
    let due: number | undefined;
    let running = false;
    let deadline: number | undefined;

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

    function wake() {
        if (running) return;
        const delay = delayMs();
        if (delay === undefined) {
            cancelDriver?.();
            cancelDriver = due = undefined;
            return;
        }
        const startAt = now() + delay;
        if (due !== undefined && due <= startAt) return;
        cancelDriver?.();
        const result = protect(() => driver.start(step, delay / 1000));
        if (!result.ok) {
            cancelDriver = due = undefined;
            onError?.(result, "Frame scheduler");
            return;
        }
        due = startAt;
        cancelDriver = result.value;
    }

    function remainingMs() {
        const own = deadline === undefined ? budget() : deadline - now();
        return Math.max(0, Math.min(own, driver.remainingMs?.() ?? own));
    }

    function step() {
        running = true;
        const time = now();
        const inCombat = fighting();
        deadline = time + (inCombat ? combatBudget : normalBudget);
        const cutoff = serial;
        let count = 0;
        for (const lane of lanes) {
            const queue = queues[lane];
            while (queue.head && queue.head.order <= cutoff && count < maxJobs) {
                if (count > 0 && remainingMs() <= 0) break;
                const entry = queue.head;
                remove(entry);
                if (lane === "idle" && driver.nowMs && inCombat && time - entry.queuedAt < idleWait) {
                    append(entry);
                    continue;
                }
                count++;
                entry.running = true;
                const result = protect(entry.run);
                entry.running = false;
                if (byKey.get(entry.key) === entry) {
                    if (result.ok && result.value === true) append(entry);
                    else byKey.delete(entry.key);
                }
                const failure = result.ok ? result.value : result;
                if (typeof failure === "object") onError?.(failure, entry.label);
            }
            if (count >= maxJobs || count > 0 && remainingMs() <= 0) break;
        }
        deadline = undefined;
        running = false;
        const delay = delayMs();
        if (delay === undefined) {
            cancelDriver = due = undefined;
            return;
        }
        due = now() + delay;
        return delay / 1000;
    }

    function queue(key: FrameKey, run: FrameJob, options?: FrameJobOptions) {
        const lane = options?.lane ?? "normal";
        const current = byKey.get(key);
        if (current && !current.running) {
            current.run = run;
            current.label = options?.label ?? current.label;
            if (rank[lane] < rank[current.lane]) {
                remove(current);
                current.lane = lane;
                append(current);
            }
        } else {
            const entry = { key, run, lane, label: options?.label ?? "Frame job", queuedAt: now(), order: 0, running: false };
            byKey.set(key, entry);
            append(entry);
        }
        wake();
    }

    function cancel(key: FrameKey) {
        const entry = byKey.get(key);
        if (!entry) return;
        byKey.delete(key);
        if (!entry.running) remove(entry);
        wake();
    }

    return { queue, cancel, remainingMs, queued: key => byKey.get(key)?.lane, combatChanged: wake };
}
