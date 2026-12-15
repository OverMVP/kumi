import { ownedArray, ownedMap, type OwnedArray, type OwnedReadonlyArray } from "@kumi/core";
import type { WoWEvent } from "@kumi/wow";

/** A frame at least this long counts as a hitch in a trace. */
export const longFrameMs = 25;
/** Events the timeline counts per second. Their individual deliveries are not kept unless they are slow. */
export const rateEventNames = ownedArray<WoWEvent>([
    "UNIT_HEALTH", "UNIT_MAXHEALTH", "UNIT_AURA", "UNIT_POWER_UPDATE", "UNIT_SPELLCAST_START", "UNIT_SPELLCAST_STOP",
    "UNIT_HEAL_PREDICTION", "UNIT_ABSORB_AMOUNT_CHANGED", "UNIT_THREAT_LIST_UPDATE", "UNIT_FLAGS",
    "NAME_PLATE_UNIT_ADDED", "NAME_PLATE_UNIT_REMOVED", "QUEST_LOG_UPDATE",
]);
/** Events worth keeping one by one: rare, and each one can start a chain of work. */
export const notableEventNames = ownedArray<WoWEvent>([
    "PLAYER_REGEN_DISABLED", "PLAYER_REGEN_ENABLED", "PLAYER_ENTERING_WORLD", "PLAYER_LEAVING_WORLD", "PLAYER_TARGET_CHANGED",
    "ADDON_RESTRICTION_STATE_CHANGED", "GROUP_ROSTER_UPDATE", "UNIT_PET", "DAMAGE_METER_COMBAT_SESSION_UPDATED",
    "DAMAGE_METER_CURRENT_SESSION_UPDATED", "DAMAGE_METER_RESET", "ENCOUNTER_START", "ENCOUNTER_END",
    "GOSSIP_SHOW", "QUEST_GREETING", "QUEST_DETAIL", "QUEST_ACCEPTED", "QUEST_PROGRESS",
    "QUEST_COMPLETE", "QUEST_TURNED_IN", "QUEST_FINISHED", "QUEST_WATCH_LIST_CHANGED",
]);

const frameCapacity = 2048;
const spanCapacity = 2048;
const bucketMs = 1000;
const bucketCount = 32;
const detailFrames = 6;
const spansPerFrame = 4;
const storedSpanLimit = 700;
const reportLimit = 7600;
const spanFloorMs = 0.1;
/** A frame-to-frame fall of the Lua heap this large means the collector freed memory. */
const collectionDropKiB = 512;

function megabytes(kib: number): string {
    return String(Math.round(kib / 102.4) / 10) + " MB";
}

export interface TraceSummary {
    readonly frames: number;
    readonly longFrames: number;
    readonly worstMs: number;
    readonly medianMs: number;
    readonly p95Ms: number;
    readonly p99Ms: number;
}

/** What Reload UI writes to SavedVariables: plain strings and numbers, so any script can read it back. */
export interface TraceSnapshot {
    readonly id: number;
    readonly reason: string;
    /** Client clock seconds when the trace was taken. */
    readonly takenAt: number;
    /** The window around the trigger, in milliseconds. */
    readonly beforeMs: number;
    readonly afterMs: number;
    /** `time,interval,combat,heap` rows joined by `;`. Times are milliseconds from the window start and the heap is Lua KiB. */
    readonly frames: string;
    /** `time|kind|label|ms|detail[|heap]`, in time order. Kinds are job, event and mark. The heap is the Lua KiB after a job. */
    readonly spans: OwnedReadonlyArray<string>;
    /** `second|NAME=count,...` for each second with counted events. */
    readonly rates: OwnedReadonlyArray<string>;
    /** A session keeps one row per second, merged for long sessions: `start|seconds|frames|avgMs|maxMs|jobMs|heapKiB|combat%|cpu|gauges`. */
    readonly seconds?: OwnedReadonlyArray<string>;
    /** What the scheduler jobs cost over the whole session, costliest first: `label|runs|totalMs|maxMs|combatMs`. */
    readonly jobs?: OwnedReadonlyArray<string>;
    /** The same for event deliveries the recorder measures: `NAME|runs|totalMs|maxMs|combatMs`. */
    readonly events?: OwnedReadonlyArray<string>;
    /** Nested jobs already included in their parent view's timing. */
    readonly viewJobs?: OwnedReadonlyArray<string>;
    /** Event | deliveries | listeners | computed | effects | binding reads | applied | layouts | geometry writes. */
    readonly work?: OwnedReadonlyArray<string>;
    /** Sustained dips independent of individual frame spikes. */
    readonly slowWindows?: OwnedReadonlyArray<string>;
    readonly summary: TraceSummary;
}

export interface TraceSpan {
    t: number;
    kind: string;
    label: string;
    ms: number;
    detail: string;
    /** Lua heap in KiB when the span ended, or 0 when it was not read. */
    heap: number;
}

type Span = TraceSpan;

interface FrameRow {
    readonly t: number;
    readonly interval: number;
    readonly combat: number;
    readonly heap: number;
}

function round(value: number): number {
    return Math.round(value * 10) / 10;
}

/** Two decimals, for costs that are often a few hundredths of a millisecond. */
function fine(value: number): number {
    return Math.round(value * 100) / 100;
}

function plain(value: number): string {
    return String(round(value));
}

function seconds(ms: number): string {
    const value = Math.round(ms / 10) / 100;
    return (value >= 0 ? "+" : "") + String(value);
}

function percentile(sorted: OwnedReadonlyArray<number>, fraction: number): number {
    if (sorted.length === 0) return 0;
    return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? 0;
}

/**
 * A ring of recent frames, scheduler jobs, event deliveries and module marks. It keeps a few seconds of history so a
 * trace can start from the moment something ended, such as combat. The recorder takes timestamps from its caller.
 */
interface WorkTotal {
    n: number;
    ms: number;
    max: number;
    fightMs: number;
}

export function createTimeline(this: void) {
    const frameTimes = ownedArray<number>();
    const frameIntervals = ownedArray<number>();
    const frameCombat = ownedArray<number>();
    const frameHeap = ownedArray<number>();
    for (let index = 0; index < frameCapacity; index++) {
        frameTimes.push(0);
        frameIntervals.push(0);
        frameCombat.push(0);
        frameHeap.push(0);
    }
    const spans = ownedArray<Span>();
    for (let index = 0; index < spanCapacity; index++) spans.push({ t: 0, kind: "", label: "", ms: 0, detail: "", heap: 0 });
    const rateIndex: Record<string, number> = {};
    for (let index = 0; index < rateEventNames.length; index++) rateIndex[rateEventNames[index]] = index;
    const rateWidth = rateEventNames.length;
    const bucketIds = ownedArray<number>();
    const bucketTotals = ownedArray<number>();
    for (let index = 0; index < bucketCount; index++) bucketIds.push(-1);
    for (let index = 0; index < bucketCount * rateWidth; index++) bucketTotals.push(0);
    // Running totals by job label and by event name. Spans keep only the recent work; these keep all of it.
    const jobTotals = ownedMap<string, WorkTotal>();
    const eventTotals = ownedMap<string, WorkTotal>();
    const viewTotals = ownedMap<string, WorkTotal>();
    let frameWrite = 0;
    let frameCount = 0;
    let spanWrite = 0;
    let spanCount = 0;

    function reset(this: void) {
        frameWrite = 0;
        frameCount = 0;
        spanWrite = 0;
        spanCount = 0;
        jobTotals.clear();
        eventTotals.clear();
        viewTotals.clear();
        for (let index = 0; index < bucketCount; index++) bucketIds[index] = -1;
    }

    function frame(this: void, t: number, interval: number, combat: boolean, heap = 0) {
        frameTimes[frameWrite] = t;
        frameIntervals[frameWrite] = interval;
        frameCombat[frameWrite] = combat ? 1 : 0;
        frameHeap[frameWrite] = heap;
        frameWrite = (frameWrite + 1) % frameCapacity;
        frameCount = Math.min(frameCapacity, frameCount + 1);
    }

    /** Add one run of a job or an event to its totals. The share in combat follows the latest frame's combat flag. */
    function cost(this: void, kind: "job" | "event" | "view", label: string, ms: number) {
        const table = kind === "job" ? jobTotals : kind === "view" ? viewTotals : eventTotals;
        let total = table.get(label);
        if (total === undefined) {
            total = { n: 0, ms: 0, max: 0, fightMs: 0 };
            table.set(label, total);
        }
        total.n += 1;
        total.ms += ms;
        if (ms > total.max) total.max = ms;
        if (frameCount > 0 && frameCombat[(frameWrite + frameCapacity - 1) % frameCapacity] === 1) total.fightMs += ms;
    }

    /** The costliest jobs or events so far as `label|runs|totalMs|maxMs|combatMs`, largest total first. */
    function totals(this: void, kind: "job" | "event" | "view", limit: number): OwnedArray<string> {
        const table = kind === "job" ? jobTotals : kind === "view" ? viewTotals : eventTotals;
        const entries = ownedArray<{ label: string; total: WorkTotal }>();
        for (const [label, total] of table) entries.push({ label, total });
        entries.sort((left, right) => right.total.ms - left.total.ms);
        const lines = ownedArray<string>();
        for (let index = 0; index < entries.length && index < limit; index++) {
            const { label, total } = entries[index]!;
            lines.push(label + "|" + String(total.n) + "|" + String(fine(total.ms)) + "|" + String(fine(total.max)) + "|" + String(fine(total.fightMs)));
        }
        return lines;
    }

    function span(this: void, kind: string, t: number, label: string, ms: number, detail: string, heap = 0) {
        if (kind === "job") cost("job", label, ms);
        if (kind !== "mark" && ms < spanFloorMs) return;
        const slot = spans[spanWrite]!;
        slot.t = t;
        slot.kind = kind;
        slot.label = label;
        slot.ms = ms;
        slot.detail = detail;
        slot.heap = heap;
        spanWrite = (spanWrite + 1) % spanCapacity;
        spanCount = Math.min(spanCapacity, spanCount + 1);
    }

    /** Count one delivery of a high-rate event. Unknown names are ignored. */
    function rate(this: void, name: string, t: number) {
        const column = rateIndex[name];
        if (column === undefined) return;
        const id = Math.floor(t / bucketMs);
        const slot = id % bucketCount;
        const base = slot * rateWidth;
        if (bucketIds[slot] !== id) {
            bucketIds[slot] = id;
            for (let index = 0; index < rateWidth; index++) bucketTotals[base + index] = 0;
        }
        bucketTotals[base + column] = bucketTotals[base + column]! + 1;
    }

    function framesBetween(from: number, to: number): OwnedArray<FrameRow> {
        const rows = ownedArray<FrameRow>();
        const first = (frameWrite + frameCapacity - frameCount) % frameCapacity;
        for (let offset = 0; offset < frameCount; offset++) {
            const slot = (first + offset) % frameCapacity;
            const t = frameTimes[slot]!;
            if (t >= from && t <= to) rows.push({ t, interval: frameIntervals[slot]!, combat: frameCombat[slot]!, heap: frameHeap[slot]! });
        }
        return rows;
    }

    function spansBetween(from: number, to: number): OwnedArray<Span> {
        const rows = ownedArray<Span>();
        const first = (spanWrite + spanCapacity - spanCount) % spanCapacity;
        for (let offset = 0; offset < spanCount; offset++) {
            const slot = spans[(first + offset) % spanCapacity]!;
            if (slot.t >= from && slot.t <= to) rows.push({ t: slot.t, kind: slot.kind, label: slot.label, ms: slot.ms, detail: slot.detail, heap: slot.heap });
        }
        // Spans are written when they end, so a long job can sit after the shorter ones it started before.
        rows.sort((left, right) => left.t - right.t);
        return rows;
    }

    function rateLines(from: number, to: number, anchor: number): OwnedArray<string> {
        const lines = ownedArray<string>();
        const firstId = Math.floor(from / bucketMs);
        const lastId = Math.floor(to / bucketMs);
        for (let id = firstId; id <= lastId; id++) {
            const slot = id % bucketCount;
            if (bucketIds[slot] !== id) continue;
            const parts = ownedArray<string>();
            for (let column = 0; column < rateWidth; column++) {
                const total = bucketTotals[slot * rateWidth + column]!;
                if (total > 0) parts.push(rateEventNames[column] + "=" + String(total));
            }
            if (parts.length > 0) lines.push(plain((id * bucketMs - anchor) / 1000) + "|" + parts.join(","));
        }
        return lines;
    }

    function storedSpans(rows: OwnedReadonlyArray<Span>, origin: number): OwnedArray<string> {
        let kept = rows;
        if (rows.length > storedSpanLimit) {
            // Marks and events always stay. The cheapest jobs go first.
            const jobs = ownedArray<Span>();
            for (const row of rows) if (row.kind === "job") jobs.push(row);
            jobs.sort((left, right) => right.ms - left.ms);
            const drop = ownedArray<Span>();
            const excess = rows.length - storedSpanLimit;
            for (let index = jobs.length - 1; index >= 0 && drop.length < excess; index--) drop.push(jobs[index]!);
            const filtered = ownedArray<Span>();
            for (const row of rows) {
                let dropped = false;
                for (const item of drop) if (item === row) dropped = true;
                if (!dropped) filtered.push(row);
            }
            kept = filtered;
        }
        const lines = ownedArray<string>();
        for (const row of kept) {
            lines.push(plain(row.t - origin) + "|" + row.kind + "|" + row.label + "|" + String(round(row.ms)) + "|" + row.detail
                + (row.heap > 0 ? "|" + String(Math.round(row.heap)) : ""));
        }
        return lines;
    }

    /**
     * Cut the window `[anchor - beforeMs, anchor + afterMs]` out of the ring: the persisted snapshot and a short text
     * report. The report names the longest frames and what ran inside each of them.
     */
    function extract(this: void, anchor: number, beforeMs: number, afterMs: number, id: number, reason: string,
        takenAt: number): { snapshot: TraceSnapshot; report: string } {
        const from = anchor - beforeMs;
        const to = anchor + afterMs;
        const rows = framesBetween(from, to);
        const work = spansBetween(from, to);
        const intervals = ownedArray<number>();
        let worst = 0;
        let long = 0;
        const triples = ownedArray<string>();
        for (const row of rows) {
            intervals.push(row.interval);
            worst = Math.max(worst, row.interval);
            if (row.interval >= longFrameMs) long += 1;
            triples.push(plain(row.t - from) + "," + plain(row.interval) + "," + String(row.combat) + "," + String(Math.round(row.heap)));
        }
        const sorted = ownedArray<number>();
        for (const interval of intervals) sorted.push(interval);
        sorted.sort((left, right) => left - right);
        const summary: TraceSummary = { frames: rows.length, longFrames: long, worstMs: round(worst),
            medianMs: round(percentile(sorted, 0.5)), p95Ms: round(percentile(sorted, 0.95)), p99Ms: round(percentile(sorted, 0.99)) };
        const rates = rateLines(from, to, anchor);
        const snapshot: TraceSnapshot = { id, reason, takenAt, beforeMs, afterMs, frames: triples.join(";"),
            spans: storedSpans(work, from), rates, summary };
        return { snapshot, report: report(snapshot, rows, work, anchor) };
    }

    function report(snapshot: TraceSnapshot, rows: OwnedReadonlyArray<FrameRow>, work: OwnedReadonlyArray<Span>,
        anchor: number): string {
        const summary = snapshot.summary;
        const lines = ownedArray<string>();
        lines.push("Trace #" + String(snapshot.id) + " " + snapshot.reason + " · window " + plain(snapshot.beforeMs / 1000) + " s before, "
            + plain(snapshot.afterMs / 1000) + " s after · " + String(summary.frames) + " frames · " + String(summary.longFrames)
            + " ≥ " + String(longFrameMs) + " ms · worst " + plain(summary.worstMs) + " · median " + plain(summary.medianMs) + " · p95 " + plain(summary.p95Ms) + " · p99 " + plain(summary.p99Ms));
        // The Lua heap tells collector pauses apart from Kumi work: a long frame with no measured job and a falling heap is a collection.
        let minHeap = 0;
        let maxHeap = 0;
        let collections = 0;
        for (let index = 0; index < rows.length; index++) {
            const heap = rows[index]!.heap;
            if (heap <= 0) continue;
            minHeap = minHeap === 0 ? heap : Math.min(minHeap, heap);
            maxHeap = Math.max(maxHeap, heap);
            if (index > 0 && rows[index - 1]!.heap - heap >= collectionDropKiB) collections += 1;
        }
        if (maxHeap > 0) {
            const first = rows[0]!.heap;
            const last = rows[rows.length - 1]!.heap;
            lines.push("Lua heap · " + megabytes(first) + " → " + megabytes(last) + " · min " + megabytes(minHeap) + " · max " + megabytes(maxHeap)
                + " · " + String(collections) + " drops ≥ " + String(collectionDropKiB) + " KiB between frames");
        }
        // One line per second: the frame cost, the job cost and what the module marks said.
        const first = Math.floor(-snapshot.beforeMs / 1000);
        const last = Math.ceil(snapshot.afterMs / 1000) - 1;
        for (let second = first; second <= last; second++) {
            const start = anchor + second * 1000;
            const end = start + 1000;
            let count = 0;
            let total = 0;
            let peak = 0;
            for (const row of rows) {
                if (row.t >= start && row.t < end) {
                    count += 1;
                    total += row.interval;
                    peak = Math.max(peak, row.interval);
                }
            }
            let jobMs = 0;
            let jobs = 0;
            for (const row of work) {
                if (row.kind === "job" && row.t >= start && row.t < end) {
                    jobMs += row.ms;
                    jobs += 1;
                }
            }
            if (count === 0) continue;
            lines.push("  " + seconds(second * 1000) + " s · " + String(count) + " frames · avg " + plain(total / count) + " · max " + plain(peak)
                + " · " + String(jobs) + " jobs " + plain(jobMs) + " ms");
        }
        const marks = ownedArray<string>();
        for (const row of work) {
            if (row.kind === "mark" || row.kind === "event") {
                marks.push(seconds(row.t - anchor) + " " + (row.kind === "event" ? "event " : "") + row.label + (row.detail === "" ? "" : " " + row.detail)
                    + (row.kind === "event" ? " " + plain(row.ms) + " ms" : ""));
            }
        }
        if (marks.length > 0) lines.push("Marks · " + marks.join(" | "));
        const longest = ownedArray<FrameRow>();
        for (const row of rows) longest.push(row);
        longest.sort((left, right) => right.interval - left.interval);
        const detailed = ownedArray<string>();
        // A hitch is a frame over the long-frame mark, or twice the usual frame on a fast display.
        const hitch = Math.min(longFrameMs, summary.medianMs * 2);
        for (let index = 0; index < longest.length && index < detailFrames; index++) {
            const row = longest[index]!;
            if (row.interval < hitch) break;
            const inside = ownedArray<Span>();
            for (const item of work) {
                if (item.kind !== "mark" && item.t >= row.t - row.interval && item.t <= row.t) inside.push(item);
            }
            inside.sort((left, right) => right.ms - left.ms);
            const parts = ownedArray<string>();
            for (let at = 0; at < inside.length && at < spansPerFrame; at++) {
                parts.push(inside[at]!.kind + " " + inside[at]!.label + " " + plain(inside[at]!.ms));
            }
            let previousHeap = 0;
            for (let at = 1; at < rows.length; at++) if (rows[at] === row) previousHeap = rows[at - 1]!.heap;
            let note = "";
            if (previousHeap > 0 && row.heap > 0) {
                const change = Math.round(row.heap - previousHeap);
                note += " · heap " + (change >= 0 ? "+" : "") + String(change) + " KiB";
            }
            for (const item of work) {
                if (item.kind === "mark" && item.label === "client" && item.t >= row.t - 1 && item.t <= row.t + 1) note += " · client " + item.detail;
            }
            detailed.push(seconds(row.t - anchor) + " " + plain(row.interval) + " ms" + (row.combat === 1 ? " combat" : "")
                + (parts.length === 0 ? " · no measured Kumi work" : " · " + parts.join(", ")) + note);
        }
        lines.push(detailed.length > 0 ? "Longest frames · " + detailed.join(" | ")
            : "No frame was longer than " + plain(hitch) + " ms");
        const rateLinesText = snapshot.rates;
        if (rateLinesText.length > 0) lines.push("Events per second (second from combat exit|counts) · " + rateLinesText.join(" | "));
        let text = lines.join("\n");
        if (text.length > reportLimit) text = text.slice(0, reportLimit - 12) + "\n[truncated]";
        return text;
    }

    return { reset, frame, span, rate, cost, totals, extract, recent: spansBetween, frameCount: () => frameCount, spanCount: () => spanCount };
}
