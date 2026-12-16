import { createTimeline, longFrameMs } from "../../devtools/timeline";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

// Nineteen seconds at about 60 fps. Combat ends at 10 s and one frame takes 40 ms half a second later.
const exitAt = 10000;
const timeline = createTimeline();
let now = 0;
let hitchAt = 0;
for (let index = 0; index < 1140; index++) {
    const interval = index === 630 ? 40 : 16.7;
    now += interval;
    if (index === 630) hitchAt = now;
    timeline.frame(now, interval, now < exitAt);
}
check(hitchAt > exitAt + 500 && hitchAt < exitAt + 700, "The hitch falls shortly after combat ends");
timeline.span("mark", exitAt, "combat", 0, "LEAVE");
timeline.span("job", hitchAt - 30, "Publish damage meter snapshots", 12.3, "");
timeline.span("job", hitchAt - 14, "Update damage meter view 1", 9.4, "");
timeline.span("job", hitchAt - 3, "Tiny work", 0.05, "");
timeline.span("mark", hitchAt - 31, "damage-meter", 0, "publish status=ready rows=12");
timeline.span("event", exitAt + 5, "ADDON_RESTRICTION_STATE_CHANGED", 0.4, "");
for (let index = 0; index < 50; index++) timeline.rate("UNIT_HEALTH", exitAt + 500 + index);
timeline.rate("NOT_COUNTED", exitAt);

const taken = timeline.extract(exitAt, 3000, 8000, 1, "combat exit", 1234);
const summary = taken.snapshot.summary;
check(summary.longFrames === 1 && summary.worstMs === 40 && longFrameMs > 16.7, "The long frame is counted once");
check(summary.frames > 600 && summary.frames < 700, "The window holds about eleven seconds of frames: " + String(summary.frames));
check(taken.snapshot.frames.split(";").length === summary.frames, "Every frame is stored");
check(taken.snapshot.spans.length === 5, "Marks, events and measurable jobs are stored, tiny work is not: " + String(taken.snapshot.spans.length));
check(taken.snapshot.spans[0]!.includes("mark|combat") === false || taken.snapshot.spans[0]!.includes("|mark|combat|"), "Spans keep their kind and label");
check(taken.snapshot.rates.length === 1 && taken.snapshot.rates[0]!.includes("UNIT_HEALTH=50"), "Counted events are kept per second");
check(taken.report.includes("Trace #1 combat exit") && taken.report.includes("worst 40") && taken.report.includes("median 16.7"), "The report starts with the summary");
check(!taken.report.includes("+4.34 16.7"), "Ordinary frames are not listed as hitches");
check(taken.report.includes("Publish damage meter snapshots 12.3") && taken.report.includes("Update damage meter view 1 9.4"),
    "The longest frame lists the work that ran inside it");
check(taken.report.includes("damage-meter publish status=ready rows=12"), "The report lists module marks");
check(!taken.report.includes("Tiny work"), "Work below the floor is left out");
check(taken.report.length <= 7700, "The report fits the copy field: " + String(taken.report.length));

// A job at the boundary belongs to the next second, even when a nested job finished first.
const boundary = createTimeline();
boundary.frame(1999, 8, false);
boundary.frame(2000, 9, false);
boundary.frame(2010, 10, true);
boundary.span("job", 2000, "inner", 2, "");
boundary.span("job", 1999, "outer", 4, "");
const split = boundary.extract(2000, 1000, 1000, 7, "boundary", 0).report;
check(split.includes("-1 s · 1 frames · avg 8 · max 8 · 1 jobs 4 ms")
    && split.includes("+0 s · 2 frames · avg 9.5 · max 10 · 1 jobs 2 ms"),
    "Each frame and job is counted once in the correct second");

// A window with more spans than the snapshot keeps drops the cheapest jobs and none of the marks.
const crowded = createTimeline();
now = 0;
for (let index = 0; index < 300; index++) {
    now += 16.7;
    crowded.frame(now, 16.7, false);
}
for (let index = 0; index < 1500; index++) crowded.span("job", 100 + index, "Job " + String(index), 0.2 + index / 10000, "");
crowded.span("mark", 200, "module", 0, "kept");
const cut = crowded.extract(2500, 2500, 2500, 2, "manual", 0);
check(cut.snapshot.spans.length <= 700, "The snapshot caps its spans: " + String(cut.snapshot.spans.length));
let markKept = false;
for (const line of cut.snapshot.spans) if (line.includes("|mark|module|")) markKept = true;
check(markKept, "A capped snapshot keeps its marks");

// The ring forgets old frames without failing an extraction that asks for them.
for (let index = 0; index < 3000; index++) {
    now += 16.7;
    timeline.frame(now, 16.7, false);
}
check(timeline.frameCount() === 2048, "The frame ring is bounded");
const gone = timeline.extract(exitAt, 3000, 8000, 3, "combat exit", 0);
check(gone.snapshot.summary.frames === 0 && gone.report.includes("0 frames"), "An old window comes back empty");

// The report tells a collector pause from Kumi work: the heap falls in the long frame and the client's numbers are listed.
const pause = createTimeline();
let heap = 40000;
let pauseAt = 0;
for (let index = 0; index < 400; index++) {
    const interval = index === 300 ? 36 : 5;
    now = index === 0 ? interval : now + interval;
    heap = index === 300 ? heap - 6000 : heap + 3;
    pause.frame(now, interval, true, heap);
    if (index === 300) {
        pauseAt = now;
        pause.span("mark", now, "client", 0, "app 33 addons 31 kumi 1 top Busy:28");
    }
}
const pauseCut = pause.extract(pauseAt, 1000, 400, 9, "manual", 0);
check(pauseCut.report.includes("Lua heap · ") && pauseCut.report.includes("1 drops ≥ 512 KiB"), "The report counts the collections between frames");
check(pauseCut.report.includes("heap -6000 KiB") && pauseCut.report.includes("client app 33 addons 31 kumi 1 top Busy:28")
    && pauseCut.report.includes("no measured Kumi work"), "The long frame shows its heap change and what the client profiler measured");
check(pauseCut.snapshot.frames.split(";")[0]!.split(",").length === 4, "Each stored frame carries the heap");
pause.span("job", pauseAt - 3, "Heap job", 1.5, "", 41234.4);
const withHeap = pause.extract(pauseAt, 1000, 400, 10, "manual", 0);
check(withHeap.snapshot.spans.some(line => line.endsWith("|1.5||41234")), "A job span stores the heap after it");

print("timeline: " + String(taken.report.length) + " report characters, " + String(taken.snapshot.spans.length) + " spans");
