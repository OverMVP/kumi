import { ownedArray, type OwnedArray } from "@kumi/core";
import type { ClientFrameCost } from "@kumi/wow";
import { spikeThresholdMs, type CaptureSummary, type CombatMark, type FrameSpike, type FrameTimingContext } from "./types";

const recentCapacity = 1024;
const contextFrames = 12;
const maxSpikes = 24;
const detailGapMs = 500;

export function createFrameCapture(this: void, readCosts: (this: void) => ClientFrameCost | undefined,
    describeFrame: (this: void, at: number, durationMs: number) => FrameTimingContext) {
    const samples = ownedArray<number>();
    for (let index = 0; index < recentCapacity; index++) samples.push(0);
    const records = ownedArray<FrameSpike>();
    let cursor = 0;
    let recentFrames = 0;
    let frames = 0;
    let spikes = 0;
    let grouped = 0;
    let worstMs = 0;
    let startedAt = 0;
    let lastCostAt = -detailGapMs;
    let mark: CombatMark | undefined;
    let pending: (Omit<FrameSpike, "after"> & { after: OwnedArray<number> }) | undefined;

    function reset(this: void, now: number) {
        cursor = 0;
        recentFrames = 0;
        frames = 0;
        spikes = 0;
        grouped = 0;
        worstMs = 0;
        startedAt = now;
        lastCostAt = -detailGapMs;
        mark = undefined;
        pending = undefined;
        records.length = 0;
    }

    function combat(this: void, entering: boolean, now: number) {
        mark = { entering, ms: now - startedAt };
    }

    function append(this: void, frameMs: number) {
        samples[cursor] = frameMs;
        cursor = (cursor + 1) % recentCapacity;
        recentFrames = Math.min(recentCapacity, recentFrames + 1);
        frames += 1;
        worstMs = Math.max(worstMs, frameMs);
    }

    function before(this: void) {
        const result = ownedArray<number>();
        const count = Math.min(contextFrames, recentFrames);
        for (let offset = count; offset > 0; offset--) result.push(samples[(cursor + recentCapacity - offset) % recentCapacity]!);
        return result;
    }

    function finishPending(this: void) {
        if (pending === undefined) return;
        if (records.length === maxSpikes) records.shift();
        records.push(pending);
        pending = undefined;
    }

    function sample(this: void, frameMs: number, inCombat: boolean, now: (this: void) => number) {
        if (pending !== undefined) {
            pending.after.push(frameMs);
            if (pending.after.length >= contextFrames) finishPending();
        }
        if (frameMs >= spikeThresholdMs) {
            spikes += 1;
            const at = now();
            const atMs = at - startedAt;
            if (pending !== undefined || atMs - lastCostAt < detailGapMs) grouped += 1;
            else {
                lastCostAt = atMs;
                pending = { id: spikes, atMs, frameMs, inCombat, mark, costs: readCosts(), timing: describeFrame(at, frameMs),
                    before: before(), after: ownedArray<number>() };
            }
        }
        append(frameMs);
    }

    function summary(this: void): CaptureSummary {
        const values = ownedArray<number>();
        for (let index = 0; index < recentFrames; index++) values.push(samples[index]!);
        values.sort((left, right) => left - right);
        const percentile = (fraction: number) => values[Math.max(0, Math.ceil(values.length * fraction) - 1)] ?? 0;
        return { frames, recentFrames, spikes, grouped, worstMs, p95Ms: percentile(0.95), p99Ms: percentile(0.99) };
    }

    function snapshot(this: void): readonly FrameSpike[] {
        return records.slice();
    }

    return { reset, sample, combat, summary, snapshot, stop: finishPending };
}
