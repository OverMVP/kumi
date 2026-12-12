import type { OwnedReadonlyArray } from "@kumi/core";
import type { ClientFrameCost } from "@kumi/wow";

/** A frame longer than this many milliseconds counts as a spike in a capture. */
export const spikeThresholdMs = 50;

export interface CombatMark {
    readonly entering: boolean;
    readonly ms: number;
}

export interface TimedWork {
    readonly kind: "event" | "job" | "startup";
    readonly label: string;
    readonly atMs: number;
    readonly durationMs: number;
}

export interface FrameTimingContext {
    readonly work: OwnedReadonlyArray<TimedWork>;
    readonly events: OwnedReadonlyArray<TimedWork>;
}

export interface CaptureTiming {
    readonly expensive: OwnedReadonlyArray<TimedWork>;
    readonly events: OwnedReadonlyArray<TimedWork>;
    readonly startup?: OwnedReadonlyArray<TimedWork>;
}

export interface FrameSpike {
    readonly id: number;
    readonly atMs: number;
    readonly frameMs: number;
    readonly inCombat: boolean;
    readonly mark?: CombatMark;
    readonly costs?: ClientFrameCost;
    readonly timing?: FrameTimingContext;
    readonly before: OwnedReadonlyArray<number>;
    readonly after: OwnedReadonlyArray<number>;
}

export interface CaptureSummary {
    readonly frames: number;
    readonly recentFrames: number;
    readonly spikes: number;
    readonly grouped: number;
    readonly worstMs: number;
    readonly p95Ms: number;
    readonly p99Ms: number;
}
