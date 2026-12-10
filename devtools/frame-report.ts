import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "@kumi/core";
import { spikeThresholdMs, type CaptureSummary, type CaptureTiming, type FrameSpike, type TimedWork } from "./types";

export function frameTime(this: void, value: number): string {
    return String(Math.round(value * 10) / 10) + " ms";
}

export function spikeLabel(this: void, spike: FrameSpike): string {
    return "#" + String(spike.id) + " · " + frameTime(spike.frameMs) + " · " + (spike.inCombat ? "In combat" : "Out of combat");
}

export function describeCombatMark(this: void, spike: FrameSpike): string {
    const mark = spike.mark;
    if (mark === undefined) return "No combat transition recorded";
    return (mark.entering ? "Entered combat" : "Left combat") + " · " + frameTime(spike.atMs - mark.ms) + " before sample";
}

function frameSequence(values: OwnedReadonlyArray<number>) {
    return values.map(value => String(Math.round(value * 10) / 10)).join(", ");
}

function appendWork(parts: OwnedArray<string>, title: string, work: OwnedReadonlyArray<TimedWork> | undefined) {
    if (work === undefined || work.length === 0) return;
    const spans = ownedArray<string>();
    for (let index = 0; index < work.length; index++) {
        const sample = work[index]!;
        spans.push(sample.kind + " " + sample.label + " " + frameTime(sample.durationMs) + " at +" + frameTime(sample.atMs));
    }
    parts.push(title + " · " + spans.join(", "));
}

export function formatFrameReport(this: void, summary: CaptureSummary | undefined, spike: FrameSpike | undefined,
    timing?: CaptureTiming): string {
    if (summary === undefined) return "";
    const parts = ownedArray<string>();
    parts.push("Capture " + String(summary.frames) + " frames · " + String(summary.spikes) + " ≥ " + String(spikeThresholdMs)
        + " ms · " + String(summary.grouped) + " without a separate sample · worst " + frameTime(summary.worstMs));
    if (summary.recentFrames > 0) parts.push("Recent " + String(summary.recentFrames) + " frames · p95 " + frameTime(summary.p95Ms)
        + " · p99 " + frameTime(summary.p99Ms));
    appendWork(parts, "Startup phases", timing?.startup);
    appendWork(parts, "Slowest Kumi work in capture", timing?.expensive);
    appendWork(parts, "Last event deliveries in capture", timing?.events);
    if (spike === undefined) return parts.join(" | ");
    parts.push(spikeLabel(spike), "Capture time " + frameTime(spike.atMs), describeCombatMark(spike));
    const costs = spike.costs;
    if (costs === undefined) parts.push("Client profiler sample unavailable");
    else {
        parts.push("Client LastTime · application " + frameTime(costs.applicationMs) + " · addons " + frameTime(costs.addonsMs)
            + " · Kumi and plugins " + frameTime(costs.kumiMs));
        for (const addon of costs.top) parts.push(addon.name + " " + frameTime(addon.ms));
    }
    if (spike.timing !== undefined) {
        appendWork(parts, "Kumi work near frame", spike.timing.work);
        appendWork(parts, "Recent event deliveries", spike.timing.events);
    }
    parts.push("Frame context in ms · before [" + frameSequence(spike.before) + "] · after [" + frameSequence(spike.after) + "]");
    return parts.join(" | ");
}
