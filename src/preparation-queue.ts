import { createFrameJob, hostFrames, type FrameJobOptions } from "./frame-scheduler";
import { ownedMap } from "./owned-collections";
import type { RuntimeScope } from "./runtime";

export type PreparationStep = (this: void) => true | void;
export interface PreparationOptions extends Pick<FrameJobOptions, "label" | "lane" | "warmup" | "work"> {
    /** Maximum distinct registrations visited in one scheduler pass. Defaults to one. */
    readonly limit?: number;
    /** Reject new work while the owning feature is inactive. */
    active?(this: void): boolean;
    /** Pause without polling. Call resume when this condition clears. */
    blocked?(this: void): boolean;
    /** Give visible primary work precedence over optional and spare capacity. */
    readonly prioritizeLive?: boolean;
}

interface Entry {
    readonly step: PreparationStep;
    readonly live?: (this: void) => boolean;
    readonly optional?: (this: void) => boolean;
    readonly order: number;
    pass?: number;
}

/** One retained frame job per owner. The scheduler sets the deadline, the queue limits fan-out. */
export function createPreparationQueue(this: void, scope: RuntimeScope | undefined, options: PreparationOptions) {
    const entries = ownedMap<PreparationStep, Entry>();
    const limit = options.limit ?? 1;
    let pass = 0;
    let serial = 0;
    const created = scope === undefined ? undefined : createFrameJob(scope, drain, options);
    if (created !== undefined && !created.ok) scope?.report(created);
    const job = created?.ok ? created.value : undefined;
    scope?.onDispose(cancel);

    function active() {
        return scope?.isActive() === true && options.active?.() !== false;
    }

    function ready() {
        return active() && !options.blocked?.();
    }

    function run(entry: Entry) {
        if (scope === undefined) return;
        const result = scope.protect(entry.step);
        if ((!result.ok || result.value !== true) && entries.get(entry.step) === entry) entries.delete(entry.step);
        scope.report(result);
    }

    function pick(last: number) {
        let spare: Entry | undefined;
        let secondary: Entry | undefined;
        for (const [, entry] of entries) {
            if (entry.order > last || entry.pass === pass) continue;
            if (entry.live?.() === false) spare ??= entry;
            else if (entry.optional?.()) secondary ??= entry;
            else return entry;
        }
        return secondary ?? spare;
    }

    function drain(this: void): true | undefined {
        if (scope === undefined || !ready()) return;
        const clock = job ?? hostFrames(scope);
        const last = serial;
        let count = 0;
        if (options.prioritizeLive) {
            pass++;
            while (count < limit) {
                const entry = pick(last);
                if (entry === undefined) break;
                entry.pass = pass;
                run(entry);
                count++;
                if (count >= limit || !ready() || clock.remainingMs() <= 0) break;
            }
        } else {
            // Registration order, one scan even for a 40-member raid.
            for (const [, entry] of entries) {
                if (entry.order > last) continue;
                run(entry);
                count++;
                if (count >= limit || !ready() || clock.remainingMs() <= 0) break;
            }
        }
        return entries.size > 0 && ready() ? true : undefined;
    }

    function resume(this: void) {
        if (entries.size > 0 && ready()) job?.schedule();
    }

    function cancel(this: void) {
        job?.cancel();
        entries.clear();
    }

    function schedule(this: void, step: PreparationStep, live?: (this: void) => boolean, optional?: (this: void) => boolean) {
        if (job === undefined || !active()) return;
        let entry = entries.get(step);
        if (entry === undefined) {
            serial++;
            entry = { step, live, optional, order: serial };
            entries.set(step, entry);
            if (entries.size === 1) resume();
        }
        return () => {
            if (entries.get(step) !== entry) return;
            entries.delete(step);
            if (entries.size === 0) job.cancel();
        };
    }

    return { schedule, resume, cancel, pending: () => entries.size };
}
