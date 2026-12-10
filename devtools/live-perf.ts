import { ownedArray, ownedMap, type OwnedReadonlyArray } from "@kumi/core";
import type { TimedWork } from "./types";

export interface LiveModuleCost {
    readonly module: string;
    readonly averageMs: number;
    readonly peakMs: number;
}

interface LiveWorkCost {
    readonly label: string;
    readonly ms: number;
}

export interface LiveSpike {
    readonly id: number;
    readonly atMs: number;
    readonly ms: number;
    readonly job?: LiveWorkCost;
    readonly event?: LiveWorkCost;
    readonly recentEvent?: string;
}

const spikeLimit = 5;
const minSpikeMs = 0.5;
const nearbyEventMs = 120;

interface JobCost {
    totalMs: number;
    peakMs: number;
}

export interface LiveWorkOptions {
    /** Display names by view ID, for example `{ nameplatesHud: "Nameplates" }`. A view without a name shows its ID. */
    readonly labels?: Readonly<Record<string, string | undefined>>;
    /** View IDs for jobs whose label does not name a view, for example `{ "Build nameplate auras": "nameplatesHud" }`. */
    readonly jobOwners?: Readonly<Record<string, string | undefined>>;
    /** A view whose own work stays out of the frame's peak, such as the monitor's own HUD. */
    readonly ignore?: string;
}

function viewOwner(this: void, label: string, jobOwners: Readonly<Record<string, string | undefined>>): string | false {
    const named = jobOwners[label];
    if (named !== undefined) return named;
    const words = label.split(" ");
    const action = words[0];
    const id = words[1];
    if ((action === "Update" || action === "Mount") && id !== undefined && words[2] === "view") return id;
    if (action === "Disable" && words[1] === "native" && words[3] === "adapter" && words[2] !== undefined) return words[2];
    return false;
}

/** Per-frame work of a live monitor: the cost of each view's jobs, the worst job and event of a frame, and the recent peaks. */
export function createLiveWork(this: void, options: LiveWorkOptions = {}) {
    const labels = options.labels ?? {};
    const jobOwners = options.jobOwners ?? {};
    const jobs = ownedMap<string, JobCost>();
    const owners = ownedMap<string, string | false>();
    const peaks = ownedArray<LiveSpike>();
    let peakJobMs = 0;
    let peakEventMs = 0;
    let peakJob = "";
    let peakEvent = "";
    let lastEvent = "";
    let lastEventAt = 0;
    let elapsedMs = 0;
    let nextId = 0;
    let published: OwnedReadonlyArray<LiveSpike> = ownedArray<LiveSpike>();
    let dirty = false;

    function observe(this: void, kind: TimedWork["kind"], label: string, ms: number) {
        if (kind === "event") {
            if (ms > peakEventMs) {
                peakEvent = label;
                peakEventMs = ms;
            }
            lastEvent = label;
            lastEventAt = elapsedMs;
            return;
        }
        if (kind !== "job") return;
        let owner = owners.get(label);
        if (owner === undefined) {
            owner = viewOwner(label, jobOwners);
            owners.set(label, owner);
        }
        if (owner !== options.ignore && ms > peakJobMs) {
            peakJob = label;
            peakJobMs = ms;
        }
        if (owner === false) return;
        const previous = jobs.get(owner);
        if (previous === undefined) jobs.set(owner, { totalMs: ms, peakMs: ms });
        else {
            previous.totalMs += ms;
            previous.peakMs = Math.max(previous.peakMs, ms);
        }
    }

    function resetFrame() {
        peakJobMs = 0;
        peakEventMs = 0;
    }

    function finishFrame(this: void, frameMs: number) {
        elapsedMs += frameMs;
        // Event delivery and scheduler jobs can overlap.
        const ms = Math.max(peakJobMs, peakEventMs);
        const cutoff = peaks[spikeLimit - 1]?.ms ?? 0;
        if (ms >= minSpikeMs && ms > cutoff) {
            nextId += 1;
            peaks.push({ id: nextId, atMs: elapsedMs, ms,
                job: peakJobMs > 0 ? { label: peakJob, ms: peakJobMs } : undefined,
                event: peakEventMs > 0 ? { label: peakEvent, ms: peakEventMs } : undefined,
                recentEvent: peakEventMs === 0 && lastEvent !== "" && elapsedMs - lastEventAt <= nearbyEventMs ? lastEvent : undefined });
            peaks.sort((left, right) => right.ms - left.ms);
            if (peaks.length > spikeLimit) peaks.length = spikeLimit;
            dirty = true;
        }
        resetFrame();
    }

    function history(this: void): OwnedReadonlyArray<LiveSpike> {
        if (dirty) {
            const snapshot = ownedArray<LiveSpike>();
            for (const spike of peaks) snapshot.push(spike);
            published = snapshot;
            dirty = false;
        }
        return published;
    }

    function snapshot(this: void, frames: number): OwnedReadonlyArray<LiveModuleCost> {
        const result = ownedArray<LiveModuleCost>();
        const divisor = Math.max(1, frames);
        for (const [module, cost] of jobs) {
            result.push({ module: labels[module] ?? module, averageMs: cost.totalMs / divisor, peakMs: cost.peakMs });
            cost.totalMs = 0;
            cost.peakMs = 0;
        }
        result.sort((left, right) => right.averageMs - left.averageMs);
        return result;
    }

    function pause(this: void) {
        jobs.clear();
        owners.clear();
        resetFrame();
        lastEvent = "";
    }

    return { observe, finishFrame, history, snapshot, pause };
}
