import type { SchedulingPolicy } from "./scheduling";
import type { OwnedMap } from "./owned-collections";
import type { FrameJobOptions, FrameKey, FrameJob, FrameLane } from "./frame-scheduler";

// Only opted-in jobs add fields beyond the eight original queue links and values.
export interface Entry {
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

export interface FairShare {
    readonly weight: number;
    scan: number;
    pass: number;
    spent: number;
}

export function laneFor(options?: FrameJobOptions): FrameLane {
    const priority = options?.work?.priority;
    if (priority === "urgent") return "user";
    if (priority === "background") return "idle";
    return priority ?? options?.lane ?? "normal";
}
export const startupPaintBudgetMs = 500;
export const rank: Record<FrameLane, number> = { user: 1, normal: 2, idle: 3 };

export function nonnegative(value: number | undefined, fallback: number) {
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : fallback;
}

export function assignOwner(owners: OwnedMap<SchedulingPolicy, FairShare>, entry: Entry, policy: SchedulingPolicy, options: FrameJobOptions) {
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

export function desiredFinish(entry: Entry) {
    return entry.targetMs === undefined ? Infinity : (entry.pending?.since ?? entry.queuedAt) + entry.targetMs;
}
