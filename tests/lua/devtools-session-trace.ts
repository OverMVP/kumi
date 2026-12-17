import { createHitchDetector, createSessionTrace } from "../../devtools/session-trace";
import { createTimeline } from "../../devtools/timeline";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

// The detector stays quiet while it learns the pace, then flags frames far above it and ignores loading screens.
const detector = createHitchDetector();
check(!detector.observe(15) && detector.threshold() === 25, "A 15 ms frame is not a hitch before the display's pace is known");
for (let index = 0; index < 300; index++) detector.observe(5);
check(detector.observe(15) && detector.observe(33) && !detector.observe(6), "Frames far above the pace are hitches once it is known");
check(!detector.observe(5000), "A loading screen is not a hitch");
const afterHitches = detector.threshold();
check(afterHitches >= 12 && afterHitches <= 13, "Hitches and loading screens do not move the threshold: " + String(afterHitches));

const fast = createHitchDetector();
for (let index = 0; index < 250; index++) fast.observe(4.2);
check(!fast.observe(7) && fast.observe(8.3), "A drop from 237 to 120 FPS gets a sample");
check(!fast.observe(8.3) && fast.observe(16), "Extra samples are limited without hiding larger stalls");
for (let index = 0; index < 250; index++) fast.observe(4.2);
check(fast.observe(8.3), "A later dip gets another sample");
fast.reset();
for (let index = 0; index < 250; index++) fast.observe(8.3);
check(!fast.observe(14), "A steady 120 FPS keeps the normal threshold");

// Twenty minutes at 200 frames per second, with the kinds of hitch the traces showed.
const timeline = createTimeline();
const session = createSessionTrace({
    recent: timeline.recent,
    cpu: () => "kumi 1 addons 2 app 5",
    gauges: () => "nameplates.plates=3",
    totals: timeline.totals,
});
const tracker = createHitchDetector();
let now = 0;
let heap = 40000;
let combat = false;
let frames = 0;

function feed(interval: number) {
    now += interval;
    heap += interval === 5 ? 2 : 0;
    frames += 1;
    timeline.frame(now, interval, combat, heap);
    const hitch = tracker.observe(interval);
    if (hitch) timeline.span("mark", now, "client", 0, "app " + String(interval) + " addons 3 kumi 1");
    session.frame(now, interval, combat, heap, hitch);
}

for (let index = 0; index < 240000; index++) {
    const second = Math.floor(now / 1000);
    combat = second >= 100 && second < 400;
    if (index === 12000) {
        // A 33 ms frame filled by one job that began inside it.
        timeline.span("job", now + 2, "Update damage-meter view 1", 32.6, "", heap);
        timeline.span("mark", now + 3, "combat", 0, "ENTER");
        timeline.span("mark", now + 4, "damage-meter", 0, "invalidate");
        timeline.span("mark", now + 32, "inside", 0, "Update damage-meter view 1 / Reactive flush 30 steps=8");
        feed(33);
    } else if (index === 24000) {
        // A frame with no measured work while the heap falls and the client profiler names another addon.
        heap -= 4000;
        feed(27);
    } else if (index === 36000) {
        timeline.span("job", now + 1, "Refresh Blizzard window skins", 4.3, "", heap);
        timeline.span("job", now + 6, "Native layout", 2.9, "", heap);
        feed(15);
    } else if (index === 48000) {
        feed(5000);
    } else feed(5);
    // Small jobs and events every frame, in and out of combat, which no span keeps because they are under the floor.
    if (index % 2 === 0) timeline.span("job", now, "Update nameplatesHud view 1", 0.04, "", heap);
    if (index % 5 === 0) timeline.cost("event", "UNIT_HEALTH", 0.03);
}

check(session.hitchCount() === 3, "Three hitches are kept and the loading screen is skipped: " + String(session.hitchCount()));
const first = session.snapshot(5, 100);
check(session.rowCount() <= 600 && session.rowSeconds() >= 2, "A long session merges its rows: " + String(session.rowCount()) + " rows of "
    + String(session.rowSeconds()) + " s");
const rowsBefore = session.rowCount();
session.snapshot(5, 101);
check(session.rowCount() === rowsBefore, "A checkpoint leaves the running session as it was");
const snapshot = first.snapshot;
check(snapshot.reason === "session" && snapshot.seconds !== undefined && snapshot.seconds.length <= 601, "The snapshot carries the per-second rows");
check(snapshot.spans.length === 3 && snapshot.spans[0]!.includes("|hitch|Update damage-meter view 1|33|"), "The first hitch is filled by the damage meter job");
check(snapshot.frames.split(";").length === 3, "Only hitch frames are stored");
check(snapshot.spans[0]!.includes("mark inside Update damage-meter view 1 / Reactive flush 30 steps=8")
    && snapshot.spans[0]!.includes("mark combat ENTER"), "Combat marks cannot displace the slow view detail");
check(snapshot.summary.frames === frames - 1 && snapshot.summary.medianMs === 5 && snapshot.summary.worstMs === 33, "The summary counts every frame but the loading screen");
check(snapshot.jobs !== undefined && snapshot.jobs.length >= 4 && snapshot.jobs[0]!.startsWith("Update nameplatesHud view 1|120000|"), "The job totals count every run, even those under the span floor: " + String(snapshot.jobs?.[0]));
const heavy = snapshot.jobs !== undefined ? snapshot.jobs.find(line => line.startsWith("Update damage-meter view 1|")) : undefined;
check(heavy !== undefined && heavy.startsWith("Update damage-meter view 1|1|32.6|32.6|"), "A single heavy job is counted once with its cost: " + String(heavy));
const nameplates = snapshot.jobs !== undefined ? snapshot.jobs[0]!.split("|") : [];
check(Number(nameplates[2]) > 4700 && Number(nameplates[3]) === 0.04 && Number(nameplates[4]) > 1100 && Number(nameplates[4]) < 1300, "A quarter of the time is combat, so about a quarter of the cost: " + nameplates.join(","));
check(snapshot.events !== undefined && snapshot.events[0]!.startsWith("UNIT_HEALTH|48000|"), "Event totals are kept: " + String(snapshot.events?.[0]));
check(first.report.includes("Where job time went · Update nameplatesHud view 1") && first.report.includes("Where event time went · UNIT_HEALTH"), "The report names the biggest consumers");
check(snapshot.summary.p99Ms === 5, "A handful of hitches do not move p99 of 240000 frames");
check(snapshot.seconds![0]!.endsWith("|nameplates.plates=3") && snapshot.seconds![0]!.includes("|kumi 1 addons 2 app 5|"), "Each row holds the client CPU and the gauges");

const report = first.report;
check(report.includes("Session #5 · 20:05") && report.includes("3 hitches"), "The report starts with the session length and the hitch count");
check(report.includes("Update damage-meter view 1 ×1") && report.includes("outside measured Kumi work ×1") && report.includes("several short Kumi jobs ×1"),
    "The hitches are grouped by what filled them");
check(report.includes("1 of 3 hitches coincide with a heap fall"), "A hitch with a falling heap is counted as a collection");
check(report.includes("client app 27 addons 3 kumi 1") && report.includes("heap -4000 KiB"), "A hitch lists the client profiler and the heap change");
check(report.includes("1 loading frames skipped"), "The loading screen is counted, not listed");
check(report.length <= 7600, "The report fits the copy field: " + String(report.length));

// A session that never sees a hitch says so.
const quiet = createSessionTrace({ recent: timeline.recent, cpu: () => "", gauges: () => "" });
for (let index = 0; index < 600; index++) quiet.frame(index * 5 + 5, 5, false, 0, false);
check(quiet.snapshot(6, 0).report.includes("No frame reached the hitch threshold"), "A quiet session reports no hitch");
timeline.reset();
timeline.cost("view", "Update nameplatesHud view 1 / Reactive flush", 1.4);
const paced = createSessionTrace({ recent: timeline.recent, cpu: () => "kumi 0.1", gauges: () => "plates=1", totals: timeline.totals });
let time = 0;
function pace(ms: number, count: number) {
    for (let i = 0; i < count; i++) {
        time += ms;
        paced.frame(time, ms, false, 0, false);
    }
}
pace(4.2, 120);
pace(150, 1);
pace(4.2, 24);
check(paced.snapshot(7, 0).snapshot.slowWindows?.length === 0, "One large frame is not a sustained dip");
pace(8.3, 62);
const slow = paced.snapshot(7, 0).snapshot;
check(slow.slowWindows?.length === 2 && slow.slowWindows[0].includes("|4.2|8.3|"), "A 120 FPS plateau survives without hitch slots");
check(slow.viewJobs?.length === 1 && slow.jobs?.length === 0, "Inner view jobs never inflate host totals");

print("session-trace: " + String(frames) + " frames, " + String(session.rowCount()) + " rows, report " + String(report.length) + " characters");
