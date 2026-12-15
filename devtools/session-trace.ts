import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "@kumi/core";
import { longFrameMs, type TraceSnapshot, type TraceSpan, type TraceSummary } from "./timeline";

// A session runs until the player stops it, so it cannot keep every frame. It keeps one row per second (merged in
// pairs when a long session outgrows the row limit), every frame that counts as a hitch with what ran inside it,
// and a histogram of all frame times for the percentiles.
const binCount = 101;
const maxRows = 600;
const maxHitches = 160;
const spansPerHitch = 3;
const warmupFrames = 240;
const hitchFactor = 2.5;
const hitchFloorMs = 8;
// At 237 FPS a drop to 120 FPS takes 8.3 ms and misses the normal 10.5 ms threshold.
const fastFrameMs = 6;
const fastHitchFactor = 1.6;
const extraSampleGapMs = 1000;
/** A frame this long is a loading screen or a freeze, not a hitch to analyse. */
const loadingMs = 2000;
const dominantShare = 0.4;
const measuredShare = 0.25;
/** A fall of the Lua heap this large between two frames is a collection. */
const collectionDropKiB = 512;
const secondDropKiB = 1024;
const outsideKumi = "outside measured Kumi work";
const mixedKumi = "several short Kumi jobs";

function round(value: number): number {
    return Math.round(value * 10) / 10;
}

function plain(value: number): string {
    return String(round(value));
}

function clock(ms: number): string {
    const total = Math.floor(ms / 1000);
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return String(minutes) + ":" + (rest < 10 ? "0" : "") + String(rest);
}

function megabytes(kib: number): string {
    return String(Math.round(kib / 102.4) / 10) + " MB";
}

/**
 * Tells a hitch from a normal frame by the display's own pace: a frame is a hitch when it is far above the running
 * average. It stays quiet for the first frames and ignores loading screens.
 */
export function createHitchDetector(this: void) {
    let average = 0;
    let seen = 0;
    let cooldown = 0;

    function threshold(): number {
        if (seen < warmupFrames) return longFrameMs;
        const factor = average <= fastFrameMs && cooldown <= 0 ? fastHitchFactor : hitchFactor;
        return Math.max(hitchFloorMs, average * factor);
    }

    function observe(this: void, interval: number): boolean {
        if (interval > loadingMs) return false;
        if (cooldown > 0) cooldown -= interval;
        const hitch = interval >= threshold();
        // Only throttle the extra samples. A larger stall always gets a full profile.
        if (hitch) cooldown = extraSampleGapMs;
        // A hitch must hardly move the average, or the next one would hide behind it. A tiny weight still lets the
        // detector follow a display that really changed its pace, which would otherwise flag every frame.
        const limited = seen === 0 ? interval : Math.min(interval, Math.max(1, average) * 3);
        const weight = hitch ? 0.002 : 0.02;
        average = seen === 0 ? interval : average + (limited - average) * weight;
        seen += 1;
        return hitch;
    }

    function reset(this: void) {
        average = 0;
        seen = 0;
        cooldown = 0;
    }

    return { observe, threshold, reset };
}

interface Hitch {
    readonly t: number;
    readonly interval: number;
    readonly combat: number;
    readonly heap: number;
    readonly heapChange: number;
    readonly cause: string;
    readonly kumiMs: number;
    readonly notes: string;
}

interface SessionRow {
    start: number;
    seconds: number;
    frames: number;
    total: number;
    max: number;
    jobMs: number;
    heap: number;
    combat: number;
    cpu: string;
    gauges: string;
}

export interface SessionHooks {
    /** The spans the timeline holds between two times, oldest first. */
    recent(this: void, from: number, to: number): OwnedReadonlyArray<TraceSpan>;
    /** The client profiler's rolling CPU for Kumi and all addons, or an empty string. Read once per second. */
    cpu(this: void): string;
    /** The latest value of every gauge, such as `plates=12`, or an empty string. Read once per second. */
    gauges(this: void): string;
    /** The costliest jobs or events so far as `label|runs|totalMs|maxMs|combatMs` lines. Read when the session is saved. */
    totals?(this: void, kind: "job" | "event" | "view", limit: number): OwnedReadonlyArray<string>;
    work?(this: void): OwnedReadonlyArray<string>;
}

function percentile(bins: OwnedReadonlyArray<number>, total: number, fraction: number): number {
    if (total === 0) return 0;
    const target = Math.max(1, Math.ceil(total * fraction));
    let seen = 0;
    for (let index = 0; index < bins.length; index++) {
        seen += bins[index]!;
        if (seen >= target) return index;
    }
    return bins.length - 1;
}

export function createSessionTrace(this: void, hooks: SessionHooks) {
    const bins = ownedArray<number>();
    for (let index = 0; index < binCount; index++) bins.push(0);
    const rows = ownedArray<SessionRow>();
    const hitches = ownedArray<Hitch>();
    let startedAt = 0;
    let started = false;
    let frames = 0;
    let longFrames = 0;
    let combatFrames = 0;
    let worst = 0;
    let loadingFrames = 0;
    let previousHeap = 0;
    let lastT = 0;
    let rowSeconds = 1;
    let second = -1;
    let secondFrames = 0;
    let secondTotal = 0;
    let secondMax = 0;
    let secondCombat = 0;
    let secondHeap = 0;
    // Keep sustained changes independently of the 160 worst individual frames. The hot path only
    // touches counters. Ignore the longest frame when estimating the normal pace of each sample.
    const dips = ownedArray<{ avg: number; line: string }>();
    let baseline = 0;
    let sampleMs = 0;
    let sampleMax = 0;
    let sampleCount = 0;
    let slowCount = 0;

    function samplePace(t: number, interval: number) {
        sampleMs += interval;
        sampleCount++;
        if (interval > sampleMax) sampleMax = interval;
        if (baseline > 0 && interval >= baseline * 1.35) slowCount++;
        if (sampleMs < 250) return;
        if (sampleCount >= 6) {
            const avg = (sampleMs - sampleMax) / (sampleCount - 1);
            if (baseline > 0 && slowCount * 2 >= sampleCount && avg >= baseline * 1.35) {
                let at = dips.length;
                if (at >= 40) {
                    at = 0;
                    for (let i = 1; i < dips.length; i++) if (dips[i].avg < dips[at].avg) at = i;
                }
                if (at === dips.length || avg > dips[at].avg) {
                    const inside = describe(t, sampleMs);
                    const line = plain(t - startedAt - sampleMs) + "|" + plain(sampleMs) + "|" + String(sampleCount)
                        + "|" + plain(baseline) + "|" + plain(avg) + "|" + plain(sampleMax) + "|" + hooks.cpu()
                        + "|" + hooks.gauges() + "|" + inside.notes;
                    const entry = { avg, line };
                    if (at === dips.length) dips.push(entry);
                    else dips[at] = entry;
                }
            }
            baseline = baseline === 0 ? avg : baseline + (avg - baseline) * 0.05;
        }
        sampleCount = sampleMs = sampleMax = slowCount = 0;
    }

    /** The row for the window in progress, or undefined before the first frame. It does not change the session. */
    function openRow(): SessionRow | undefined {
        if (second < 0 || secondFrames === 0) return undefined;
        const from = startedAt + second * rowSeconds * 1000;
        let jobMs = 0;
        for (const item of hooks.recent(from, from + rowSeconds * 1000)) if (item.kind === "job") jobMs += item.ms;
        return { start: second * rowSeconds, seconds: rowSeconds, frames: secondFrames, total: secondTotal, max: secondMax, jobMs, heap: secondHeap,
            combat: secondCombat, cpu: hooks.cpu(), gauges: hooks.gauges() };
    }

    function closeSecond() {
        const row = openRow();
        if (row === undefined) return;
        rows.push(row);
        if (rows.length > maxRows) mergeRows();
    }

    /** Merge neighbours so a session of any length keeps a bounded number of rows. Later rows are as wide as the merged ones. */
    function mergeRows() {
        const merged = ownedArray<SessionRow>();
        for (let index = 0; index < rows.length; index += 2) {
            const left = rows[index]!;
            const right = rows[index + 1];
            if (right === undefined) {
                merged.push(left);
                continue;
            }
            merged.push({ start: left.start, seconds: left.seconds + right.seconds, frames: left.frames + right.frames,
                total: left.total + right.total, max: Math.max(left.max, right.max), jobMs: left.jobMs + right.jobMs,
                heap: right.heap, combat: left.combat + right.combat, cpu: right.cpu, gauges: right.gauges });
        }
        rows.length = 0;
        for (const row of merged) rows.push(row);
        rowSeconds *= 2;
    }

    /** What ran inside a hitch: the longest jobs and events that overlap it, and the notes the client profiler left. */
    function describe(t: number, interval: number): { cause: string; kumiMs: number; notes: string } {
        const begin = t - interval;
        const inside = ownedArray<TraceSpan>();
        let client = "";
        const marks = ownedArray<string>();
        const viewMarks = ownedArray<string>();
        for (const item of hooks.recent(begin - 40, t + 1)) {
            if (item.kind === "mark") {
                if (item.label === "client") client = item.detail;
                else if (item.label === "inside") {
                    if (item.t >= begin && viewMarks.length < 2) viewMarks.push(item.detail);
                }
                else if (item.t >= begin && marks.length < 2) marks.push(item.label + " " + item.detail);
            } else if (item.t < t && item.t + item.ms >= begin) inside.push(item);
        }
        inside.sort((left, right) => right.ms - left.ms);
        let kumiMs = 0;
        for (const item of inside) if (item.kind === "job") kumiMs += item.ms;
        const top = inside.length > 0 ? inside[0]! : undefined;
        let cause = outsideKumi;
        if (top !== undefined && top.ms >= interval * dominantShare) cause = top.label;
        else if (kumiMs >= interval * measuredShare) cause = mixedKumi;
        const parts = ownedArray<string>();
        for (let index = 0; index < inside.length && index < spansPerHitch; index++) {
            parts.push(inside[index]!.kind + " " + inside[index]!.label + " " + plain(inside[index]!.ms));
        }
        for (const mark of marks) parts.push("mark " + mark);
        for (const detail of viewMarks) parts.push("mark inside " + detail);
        if (client !== "") parts.push("client " + client);
        return { cause, kumiMs, notes: parts.join("; ") };
    }

    function addHitch(t: number, interval: number, combat: boolean, heap: number) {
        const found = describe(t, interval);
        const change = previousHeap > 0 && heap > 0 ? Math.round(heap - previousHeap) : 0;
        hitches.push({ t, interval, combat: combat ? 1 : 0, heap, heapChange: change, cause: found.cause, kumiMs: found.kumiMs, notes: found.notes });
        if (hitches.length <= maxHitches) return;
        let smallest = 0;
        for (let index = 1; index < hitches.length; index++) if (hitches[index]!.interval < hitches[smallest]!.interval) smallest = index;
        hitches.splice(smallest, 1);
    }

    /** Feed one frame. `hitch` comes from the detector, which the caller shares with its own per-hitch work. */
    function frame(this: void, t: number, interval: number, combat: boolean, heap: number, hitch: boolean) {
        if (interval > loadingMs) {
            loadingFrames += 1;
            previousHeap = heap;
            sampleCount = sampleMs = sampleMax = slowCount = baseline = 0;
            return;
        }
        if (!started) {
            started = true;
            startedAt = t - interval;
        }
        lastT = t;
        samplePace(t, interval);
        let index = Math.floor((t - startedAt) / (rowSeconds * 1000));
        if (index !== second) {
            closeSecond();
            index = Math.floor((t - startedAt) / (rowSeconds * 1000));
            second = index;
            secondFrames = 0;
            secondTotal = 0;
            secondMax = 0;
            secondCombat = 0;
        }
        secondFrames += 1;
        secondTotal += interval;
        secondMax = Math.max(secondMax, interval);
        if (combat) secondCombat += 1;
        if (heap > 0) secondHeap = heap;
        frames += 1;
        if (combat) combatFrames += 1;
        if (interval >= longFrameMs) longFrames += 1;
        worst = Math.max(worst, interval);
        const bin = Math.min(binCount - 1, Math.floor(interval));
        bins[bin] = bins[bin]! + 1;
        if (hitch) addHitch(t, interval, combat, heap);
        previousHeap = heap;
    }

    function sortedHitches(): OwnedArray<Hitch> {
        const copy = ownedArray<Hitch>();
        for (const item of hitches) copy.push(item);
        copy.sort((left, right) => left.t - right.t);
        return copy;
    }

    function summary(): TraceSummary {
        return { frames, longFrames, worstMs: round(worst), medianMs: percentile(bins, frames, 0.5),
            p95Ms: percentile(bins, frames, 0.95), p99Ms: percentile(bins, frames, 0.99) };
    }

    function rowLine(row: SessionRow): string {
        const average = row.frames === 0 ? 0 : row.total / row.frames;
        const combatShare = row.frames === 0 ? 0 : Math.round(100 * row.combat / row.frames);
        return String(row.start) + "|" + String(row.seconds) + "|" + String(row.frames) + "|" + plain(average) + "|" + plain(row.max)
            + "|" + plain(row.jobMs) + "|" + String(Math.round(row.heap)) + "|" + String(combatShare) + "|" + row.cpu + "|" + row.gauges;
    }

    /** One line that names the biggest consumers: `label 123 ms (45% in combat, ×678, worst 9.1)`. */
    function consumers(title: string, lines: OwnedReadonlyArray<string> | undefined, limit: number): string | undefined {
        if (lines === undefined || lines.length === 0) return undefined;
        const parts = ownedArray<string>();
        for (let index = 0; index < lines.length && index < limit; index++) {
            const cells = lines[index]!.split("|");
            const total = Number(cells[2]);
            const fight = total > 0 ? Math.round(100 * Number(cells[4]) / total) : 0;
            parts.push(cells[0]! + " " + cells[2]! + " ms (" + String(fight) + "% in combat, ×" + cells[1]! + ", worst " + cells[3]! + ")");
        }
        return title + " · " + parts.join(" | ");
    }

    function report(id: number, current: TraceSummary, all: OwnedReadonlyArray<SessionRow>): string {
        const ordered = sortedHitches();
        const elapsed = lastT - startedAt;
        const lines = ownedArray<string>();
        const perMinute = elapsed >= 60000 ? " (" + plain(ordered.length / (elapsed / 60000)) + " per minute)" : "";
        lines.push("Session #" + String(id) + " · " + clock(elapsed) + " · " + String(frames) + " frames · median " + String(current.medianMs)
            + " · p95 " + String(current.p95Ms) + " · p99 " + String(current.p99Ms) + " · worst " + plain(current.worstMs) + " · "
            + String(current.longFrames) + " ≥ " + String(longFrameMs) + " ms · " + String(ordered.length) + " hitches" + perMinute
            + " · " + clock(frames === 0 ? 0 : elapsed * combatFrames / frames) + " in combat"
            + (loadingFrames > 0 ? " · " + String(loadingFrames) + " loading frames skipped" : ""));
        if (dips.length > 0) {
            let worstDip = dips[0];
            for (const dip of dips) if (dip.avg > worstDip.avg) worstDip = dip;
            const fields = worstDip.line.split("|");
            lines.push("Sustained slow windows kept " + String(dips.length) + " · worst +" + clock(Number(fields[0]))
                + " · " + fields[3] + " → " + fields[4] + " ms excluding the longest frame · " + fields[6]);
        }
        let minHeap = 0;
        let maxHeap = 0;
        let drops = 0;
        for (let index = 0; index < all.length; index++) {
            const heap = all[index]!.heap;
            if (heap <= 0) continue;
            minHeap = minHeap === 0 ? heap : Math.min(minHeap, heap);
            maxHeap = Math.max(maxHeap, heap);
            if (index > 0 && all[index - 1]!.heap - heap >= secondDropKiB) drops += 1;
        }
        if (maxHeap > 0) {
            lines.push("Lua heap · " + megabytes(all[0]!.heap) + " → " + megabytes(all[all.length - 1]!.heap) + " · min " + megabytes(minHeap)
                + " · max " + megabytes(maxHeap) + " · " + String(drops) + " falls ≥ " + megabytes(secondDropKiB) + " between rows");
        }
        // Group the hitches by what filled them. Work outside Kumi, on a falling heap, is the collector or another addon.
        const groups = ownedArray<{ label: string; count: number; total: number; worst: number }>();
        let withDrop = 0;
        for (const item of ordered) {
            if (item.heapChange <= -collectionDropKiB) withDrop += 1;
            let at = groups.findIndex(entry => entry.label === item.cause);
            if (at < 0) {
                groups.push({ label: item.cause, count: 0, total: 0, worst: 0 });
                at = groups.length - 1;
            }
            const group = groups[at]!;
            group.count += 1;
            group.total += item.interval;
            group.worst = Math.max(group.worst, item.interval);
        }
        groups.sort((left, right) => right.total - left.total);
        const causes = ownedArray<string>();
        for (const group of groups) causes.push(group.label + " ×" + String(group.count) + " (avg " + plain(group.total / group.count) + ", worst " + plain(group.worst) + " ms)");
        if (causes.length > 0) {
            lines.push("Hitch causes · " + causes.join(" | "));
            lines.push(String(withDrop) + " of " + String(ordered.length) + " hitches coincide with a heap fall ≥ " + String(collectionDropKiB) + " KiB (a collection)");
        }
        const jobLine = consumers("Where job time went", hooks.totals?.("job", 12), 12);
        if (jobLine !== undefined) lines.push(jobLine);
        const eventLine = consumers("Where event time went", hooks.totals?.("event", 8), 8);
        if (eventLine !== undefined) lines.push(eventLine);
        const worstFirst = ownedArray<Hitch>();
        for (const item of ordered) worstFirst.push(item);
        worstFirst.sort((left, right) => right.interval - left.interval);
        const detailed = ownedArray<string>();
        for (let index = 0; index < worstFirst.length && index < 10; index++) {
            const item = worstFirst[index]!;
            detailed.push("+" + clock(item.t - startedAt) + " " + plain(item.interval) + " ms" + (item.combat === 1 ? " combat" : "")
                + (item.heapChange !== 0 ? " · heap " + (item.heapChange > 0 ? "+" : "") + String(item.heapChange) + " KiB" : "")
                + " · " + (item.notes === "" ? "no measured Kumi work" : item.notes));
        }
        if (detailed.length > 0) lines.push("Worst hitches · " + detailed.join(" | "));
        else lines.push("No frame reached the hitch threshold for this session.");
        let text = lines.join("\n");
        if (text.length > 7600) text = text.slice(0, 7588) + "\n[truncated]";
        return text;
    }

    /** Build the snapshot and the report from what the session holds now. The session keeps recording. */
    function snapshot(this: void, id: number, takenAt: number): { snapshot: TraceSnapshot; report: string } {
        // The second in progress counts as its own row, so a checkpoint does not disturb the running session.
        const all = ownedArray<SessionRow>();
        for (const row of rows) all.push(row);
        const open = openRow();
        if (open !== undefined) all.push(open);
        const current = summary();
        const ordered = sortedHitches();
        const triples = ownedArray<string>();
        const spans = ownedArray<string>();
        for (const item of ordered) {
            triples.push(plain(item.t - startedAt) + "," + plain(item.interval) + "," + String(item.combat) + "," + String(Math.round(item.heap)));
            spans.push(plain(item.t - startedAt) + "|hitch|" + item.cause + "|" + plain(item.interval) + "|" + item.notes
                + (item.heapChange !== 0 ? "; heap " + String(item.heapChange) : ""));
        }
        const seconds = ownedArray<string>();
        for (const row of all) seconds.push(rowLine(row));
        const slowWindows = ownedArray<string>();
        for (const dip of dips) slowWindows.push(dip.line);
        const text = report(id, current, all);
        const result: TraceSnapshot = { id, reason: "session", takenAt, beforeMs: 0, afterMs: Math.round(lastT - startedAt), frames: triples.join(";"),
            spans, rates: ownedArray<string>(), seconds, summary: current,
            slowWindows, work: hooks.work?.(), viewJobs: hooks.totals?.("view", 60) ?? ownedArray<string>(),
            jobs: hooks.totals?.("job", 40) ?? ownedArray<string>(), events: hooks.totals?.("event", 40) ?? ownedArray<string>() };
        return { snapshot: result, report: text };
    }

    function elapsedMs(this: void): number {
        return started ? lastT - startedAt : 0;
    }

    return { frame, snapshot, summary, elapsedMs, hitchCount: () => hitches.length, rowCount: () => rows.length, rowSeconds: () => rowSeconds };
}
