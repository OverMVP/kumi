import type { AnyStoreFactory } from "../state/setup-store";

/** Per-pass limits for work that can yield between items. Time is shared with the runtime. */
export interface FrameWork {
    /** Soft duration limit for a frame batch. Checked between items within the scheduler's remaining time. */
    readonly sliceMs?: number;
    readonly maxItems?: number;
    /** Defaults to the job's existing lane. */
    readonly priority?: "urgent" | "normal" | "background";
    /** Desired maximum queue age in milliseconds. This is a soft scheduling hint. */
    readonly targetMs?: number;
}

export interface SchedulingPolicy {
    /** Relative share while other policies have ready work in the same lane. */
    readonly weight?: number;
    readonly work: Readonly<Record<string, FrameWork>>;
}

export interface ScheduledStore {
    readonly store: AnyStoreFactory;
    readonly policy: SchedulingPolicy;
}

/** Assign only this store to a policy, leaving the module's other stores and views alone. */
export function scheduleStore(this: void, store: AnyStoreFactory, policy: SchedulingPolicy): ScheduledStore {
    return { store, policy };
}

/** Preserve the application's policy and work names. Runtime state never lives on this object. */
export function defineScheduling<const Policies extends Readonly<Record<string, SchedulingPolicy>>>(
    this: void,
    policies: Policies,
): Policies {
    return policies;
}
