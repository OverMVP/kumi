import { createFrameScheduler } from "../../src/frame-scheduler";
import { createFrameCapture, createLiveWork, devTrace, formatFrameReport, spikeThresholdMs } from "../../devtools";
import { createTimeline } from "../../devtools/timeline";
import { devViewInput, devViewTiming } from "../../wow/dev-mark";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

// A capture counts slow frames, keeps the context around the first of a group and reports percentiles.
let clock = 0;
const capture = createFrameCapture(() => undefined, (at, durationMs) => ({ work: [] as never, events: [] as never }));
capture.reset(0);
for (let frame = 0; frame < 40; frame++) {
    clock += 16;
    capture.sample(16, false, () => clock);
}
capture.combat(true, clock);
clock += 80;
capture.sample(80, true, () => clock);
for (let frame = 0; frame < 14; frame++) {
    clock += 16;
    capture.sample(16, true, () => clock);
}
capture.stop();
const summary = capture.summary();
check(summary.frames === 55 && summary.spikes === 1 && summary.worstMs === 80, "A capture counts its frames and its one spike");
const spikes = capture.snapshot();
check(spikes.length === 1 && spikes[0]!.frameMs === 80 && spikes[0]!.inCombat, "The spike keeps its frame time and the combat state");
check(spikes[0]!.mark?.entering === true, "The spike keeps the combat transition before it");
check(spikes[0]!.before.length === 12 && spikes[0]!.after.length === 12, "The spike keeps twelve frames on each side");
const report = formatFrameReport(summary, spikes[0], undefined);
check(report.includes("Capture 55 frames") && report.includes("#1") && report.includes("Entered combat"), "The report names the capture, the spike and the transition");
check(spikeThresholdMs === 50, "The spike threshold is 50 ms");

// The live monitor names a view by its option, ignores one view's own work and finds the frame's worst job.
const live = createLiveWork({ labels: { sampleHud: "Sample" }, jobOwners: { "Build sample": "sampleHud" }, ignore: "toolsHud" });
live.observe("job", "Update sampleHud view 1", 2);
live.observe("job", "Build sample", 1);
live.observe("job", "Update toolsHud view 1", 9);
live.observe("event", "UNIT_AURA", 0.4);
live.finishFrame(16);
const costs = live.snapshot(1);
check(costs.length === 2 || costs.length === 1, "The monitor groups jobs by view");
let sample = 0;
for (const cost of costs) if (cost.module === "Sample") sample = cost.averageMs;
check(sample === 3, "A view's jobs add up under its display name, including a job named by jobOwners");
const peaks = live.history();
check(peaks.length === 1 && peaks[0]!.job?.label === "Update sampleHud view 1", "The ignored view does not become the frame's peak job");

// The trace wrapper stays off until something asks for timing.
check(devTrace.timing.onJob === undefined && devTrace.eventTiming.begin === undefined, "Timing is off while nothing records");
devTrace.stop();

loadstring("GetTimePreciseSec = function() return 1 end")();
let observed = 0;
const hooks = { onJob: undefined as ((this: void, label: string, elapsed: number) => void) | undefined };
const scheduler = createFrameScheduler({ start: () => () => {}, nowMs: () => 1, diagnostics: hooks });
function runPass() {
    scheduler.queue("sample", () => {}, { label: "sample" });
    scheduler.step(true);
}
runPass();
hooks.onJob = label => { if (label === "sample") observed++; };
runPass();
hooks.onJob = undefined;
runPass();
check(observed === 1, "The same host observes only the frame recorded between enabling and disabling timing");

const timeline = createTimeline();
const owner = "demo view 1";
const job = "Update demo view 1 / Reactive flush";
devViewInput(owner, 42, "inactive");
devTrace.traceOn(timeline);
devViewInput(owner, 1, "health");
devViewInput(owner, 1, "health");
devViewInput(owner, 2, "threat");
devViewTiming()?.(job, 3, 5, owner);
devViewInput(owner, 3, "release");
devViewTiming()?.(job, 0.1, 1, owner);
devViewTiming()?.(job, 2, 4, owner);
devTrace.traceOff();
const samples = timeline.recent(0, 1001);
check(samples.length === 2 && samples[0]!.detail.includes("steps=5 inputSlots=2") && samples[0]!.detail.includes("health=2")
    && samples[0]!.detail.includes("threat=1"), "A slow slice counts distinct input slots and repeated input categories");
check(samples[1]!.detail.endsWith("steps=4") && devViewTiming() === undefined,
    "A fast slice consumes its inputs and stopping the trace disconnects the observer");

print("devtools-capture checks passed");
