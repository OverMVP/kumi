import { createElement, jsxMap, ref, type Result, type StyleClass } from "../../src";
import type { FrameStep } from "../../src/frame-scheduler";
import { createRuntime } from "../../src/runtime";
import { resolveStyleClasses } from "../../src/style-classes";
import { createEvents } from "../../wow/events";
import type { FrameParent } from "../../wow/frames";
import { api, type LuaMultiReturn } from "../../wow/native";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function collectgarbage(this: void, action: "collect" | "stop" | "restart" | "count"): number;
declare const os: { clock(this: void): number };
declare const string: { format(this: void, pattern: string, value: number): string };
declare const __elementBudgetThreadMegacycles: ((this: void) => number) | undefined;

const keyedCount = 352;
const nestedLeaves = 145;
const elements = 500;
const expectedFrames = elements + keyedCount;
const idleFrames = 120;
const samples = 15;
const warmups = 3;
const forward = Array.from({ length: keyedCount }, (_, index) => index + 1);
const backward = [...forward].reverse();
// On Windows the C runtime's Lua clock can include time spent off CPU.
const clock = __elementBudgetThreadMegacycles ?? (() => os.clock() * 1000);
const clockMetric = __elementBudgetThreadMegacycles === undefined ? "lua_clock_ms" : "cpu_mcycles";

interface Counters {
    created: number;
    writes: number;
    queued: number;
    jobs: number;
    driverStarts: number;
    ticks: number;
    observers: number;
    mediaWrites: number;
}

class FixtureFrame {
    private shown = true;
    private width = 250;
    private resized?: (this: void, frame: FixtureFrame, width: number, height: number) => void;
    y = 0;

    constructor(private readonly counters: Counters, readonly parent?: FixtureFrame) {}

    GetObjectType() { return "Frame"; }
    GetWidth() { return this.width; }
    HasScript(name: string) { return name === "OnSizeChanged"; }
    HookScript(_name: string, callback: (this: void, frame: FixtureFrame, width: number, height: number) => void) { this.resized = callback; }
    resize(width: number) { this.width = width; this.resized?.(this, width, 0); }
    IsForbidden() { return false; }
    IsProtected(): LuaMultiReturn<[boolean, boolean]> { return $multi(false, false); }
    IsShown() { return this.shown; }
    IsVisible(): boolean { return this.shown && this.parent?.IsVisible() !== false; }
    SetShown(shown: boolean) { this.shown = shown; this.counters.writes++; }
    Show() { this.SetShown(true); }
    Hide() { this.SetShown(false); }
    SetPoint(_point: string, _parent: FixtureFrame, _relative: string, _x: number, y: number) {
        this.y = y;
        this.counters.writes++;
    }
    SetAllPoints() { this.counters.writes++; }
    ClearAllPoints() { this.counters.writes++; }
    SetAlpha(_alpha: number) { this.counters.writes++; this.counters.mediaWrites++; }
}

const native = api as unknown as {
    CreateFrame(this: void, kind: string, name?: string, parent?: FixtureFrame): FixtureFrame;
    InCombatLockdown(this: void): boolean;
    UIParent: FixtureFrame;
};

function check(condition: unknown, message: string): asserts condition {
    if (!condition) error(message);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

interface Stage {
    elapsed: number;
    kib: number;
}

const breakpoints = { base: 0, compact: 530, narrow: 760, wide: 1080 } as const;
const widths = ["compact", "narrow", "wide"] as const;

function run(withMedia = false) {
    const counters: Counters = { created: 0, writes: 0, queued: 0, jobs: 0, driverStarts: 0, ticks: 0, observers: 0, mediaWrites: 0 };
    const frames: FixtureFrame[] = [];
    const parent = new FixtureFrame(counters);
    native.UIParent = parent;
    const events = createEvents(() => {
        counters.observers++;
        return () => { counters.observers--; };
    });
    native.CreateFrame = (kind, _name, owner) => {
        check(kind === "Frame", "The layout budget workload contains frames only");
        const frame = new FixtureFrame(counters, owner);
        frames.push(frame);
        counters.created++;
        return frame;
    };
    native.InCombatLockdown = () => false;

    let pending: FrameStep | undefined;
    let now = 0;
    const failures: string[] = [];
    const runtime = createRuntime(() => () => {}, failure => { failures.push(failure.reason); }, protect, {
        driver: {
            nowMs: () => now,
            start(step) {
                counters.driverStarts++;
                pending = step;
                return () => { if (pending === step) pending = undefined; };
            },
        },
    });
    const frameJobs = runtime.frameJobs;
    const queue = frameJobs.queue;
    frameJobs.queue = (key, job, options) => {
        counters.queued++;
        queue(key, () => { counters.jobs++; return job(); }, options);
    };

    function tick() {
        now += 16;
        const step = pending;
        if (step === undefined) return;
        counters.ticks++;
        if (step() === undefined && pending === step) pending = undefined;
    }

    function drain() {
        for (let frame = 0; frame < 256 && pending !== undefined; frame++) tick();
        check(pending === undefined && failures.length === 0, "Frame budget did not settle: " + failures.join("\n"));
    }

    function unchanged(phase: string) {
        const before = { ...counters };
        for (let frame = 0; frame < idleFrames; frame++) tick();
        check(pending === undefined && counters.ticks === before.ticks && counters.queued === before.queued
            && counters.jobs === before.jobs && counters.driverStarts === before.driverStarts
            && counters.created === before.created && counters.writes === before.writes,
        phase + " must stay idle with zero driver steps, queued jobs, or native writes");
    }

    function measure<T>(operation: (this: void) => T): { result: T; stage: Stage } {
        const bytes = collectgarbage("count");
        const start = clock();
        const result = operation();
        const elapsed = clock() - start;
        const kib = collectgarbage("count") - bytes;
        return { result, stage: { elapsed, kib } };
    }

    const rows = ref<readonly number[]>(forward);
    let first: FixtureFrame | undefined;
    collectgarbage("collect");
    collectgarbage("stop");
    try {
        const mounted = measure(() => {
            const view = value(mountNative(parent as unknown as FrameParent, runtime, () => createElement("div", {},
                jsxMap(() => rows.value, row => row, (row, index, key) => createElement("div", {
                    key, part: row === 1 ? "first-row" : undefined, anchor: { point: "TOPLEFT", y: -index },
                }), true),
                createElement("div", {}, createElement("div", {},
                    ...Array.from({ length: nestedLeaves }, (_, index) => createElement("div", withMedia ? {
                        style: { mediaStyles: [{ when: { minWidth: widths[index % widths.length] }, style: { opacity: 0.5 } }] },
                    } : {})))),
            ), { media: { breakpoints, events, reducedMotion: ref(false) },
                frame(frame, props) { if (props.part === "first-row") first = frame as unknown as FixtureFrame; } }));
            drain();
            return view;
        });
        check(counters.created === expectedFrames && first !== undefined && first.y === 0,
            "Mount must create 500 elements plus one physical frame per keyed row");
        unchanged("mounted");

        const reordered = measure(() => { rows.value = backward; drain(); });
        check(counters.created === expectedFrames && Number(first.y) === 1 - keyedCount,
            "Reversing the keys must move the original first row without remounting any native frame");
        unchanged("reordered");

        const observers = counters.observers;
        check(observers === (withMedia ? 1 : 0), "Media nodes under the same container must share one observer");
        const writesBefore = counters.mediaWrites;
        parent.resize(600);
        drain();
        const crossing = counters.mediaWrites - writesBefore;
        check(crossing === (withMedia ? Math.ceil(nestedLeaves / widths.length) : 0), "Only nodes crossing compact should repaint");
        parent.resize(250);
        drain();
        const beforeAll = counters.mediaWrites;
        const resized = measure(() => { parent.resize(1200); drain(); });
        const all = counters.mediaWrites - beforeAll;
        check(all === (withMedia ? nestedLeaves : 0), "One resize should touch each matching node once");
        unchanged("resized");

        const unmounted = measure(() => { mounted.result.dispose(); drain(); });
        check(frames.every(frame => !frame.IsVisible()), "Unmount must hide the whole native tree");
        check(counters.observers === 0, "Last scope must release the media observer");
        unchanged("unmounted");
        return { mount: mounted.stage, reorder: reordered.stage, unmount: unmounted.stage, resize: resized.stage, observers, crossing, all };
    } finally {
        collectgarbage("restart");
    }
}

function rounded(value: number) { return string.format("%.3f", value); }

function summarize(stages: readonly Stage[], read: (this: void, sample: Stage) => number) {
    const values = stages.map(stage => read(stage)).sort((a, b) => a - b);
    return rounded(values[Math.floor(values.length / 2)]) + " min=" + rounded(values[0]) + " max=" + rounded(values[values.length - 1]);
}

function directStyleClasses() {
    const tile: StyleClass = {
        className: "tile", width: 20,
        stateStyles: [{ when: ["hover"], paint: { opacity: 0.8 } }],
        mediaStyles: [{ when: { minWidth: "400px" }, style: { width: 40 } }],
    };
    const first = resolveStyleClasses(tile);
    tile.width = 30;
    const second = resolveStyleClasses(tile);
    first.style.width = 10;
    check(second.className === "tile" && second.style.width === 30 && tile.width === 30,
        "Single-class resolution sees current input and isolates the result per element");
    check(second.style.stateStyles !== tile.stateStyles && second.style.stateStyles?.[0] === tile.stateStyles?.[0],
        "Single-class resolution copies the state array but retains its variants");
    check(second.style.mediaStyles !== tile.mediaStyles && second.style.mediaStyles?.[0] === tile.mediaStyles?.[0],
        "Single-class resolution copies the media array but retains its variants");
}

directStyleClasses();
for (let pass = 0; pass < warmups; pass++) run();
const timings = Array.from({ length: samples }, () => run());
print("element-node-budget elements=" + elements + " keyed=" + keyedCount + " nested_leaves=" + nestedLeaves
    + " native_frames=" + expectedFrames + " idle_frames_per_phase=" + idleFrames + " idle_work=0 samples=" + samples + " warmups=" + warmups);
for (const phase of ["mount", "reorder", "unmount"] as const) {
    const stages = timings.map(timing => timing[phase]);
    print("element-node-budget " + phase + " " + clockMetric + "_median=" + summarize(stages, stage => stage.elapsed));
    print("element-node-budget " + phase + " allocated_kib_median=" + summarize(stages, stage => stage.kib));
}

for (const [label, runs] of [["without-media", timings], ["with-media", Array.from({ length: 3 }, () => run(true))]] as const) {
    const { observers, crossing, all } = runs[0];
    print("element-node-budget resize " + label + " observers=" + observers + " crossing_writes=" + crossing
        + " all_breakpoints_writes=" + all + " remaining_observers=0 idle_work=0 " + clockMetric + "_median="
        + summarize(runs.map(run => run.resize), stage => stage.elapsed));
}
