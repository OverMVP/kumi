import { createStyleTransitions } from "../../animation/color-transition";
import { createRuntime } from "../../src/runtime";
import type { FrameStep } from "../../src/frame-scheduler";
import { protect } from "../../wow/protect";
import { cssMotion } from "../../wow/css-motion";
import type { RGBA } from "../../utils/colors";

declare function error(this: void, msg: string): never;
declare function print(this: void, ...items: (number | string)[]): void;
declare function loadstring(this: void, input: string): (this: void) => void;
declare function collectgarbage(this: void, mode: string): number;
declare function benchClock(this: void): number;
declare function setTime(this: void, time: number): void;
loadstring(`local t=0; function GetTime() return t end; function setTime(n) t=n end; benchClock=os.clock`)();
let time = 0;
let step: FrameStep | undefined;
const stop = () => { step = undefined; };
const runtime = createRuntime(() => () => {}, failure => error(failure.reason), protect, {
    driver: { start: run => { step = run; return stop; }, nowMs: () => time * 1000 },
});
const owner = runtime.scope();
let writes = 0;
let alpha = 0;
let visible = false;
function draw(value: number) { alpha = value; writes++; }
const fade = cssMotion.tween(owner, { duration: 0.25, timing: "ease-out" }, draw, value => { visible = value; });
const black: RGBA = [0, 0, 0, 1];
const white: RGBA = [1, 1, 1, 1];
const color = createStyleTransitions(owner, { now: () => time, maxStep: 1 / 30, paint: (_: object, value) => draw(value[0]) });
const key = {};
function frames(n: number) {
    for (let i = 0; i < n; i++) {
        time += 1 / 64;
        setTime(time);
        const run = step;
        if (run && run() === undefined && step === run) step = undefined;
    }
}
function measure(label: string, run: (this: void) => void) {
    run();
    collectgarbage("collect");
    collectgarbage("stop");
    const start = benchClock();
    const before = collectgarbage("count");
    const previous = writes;
    run();
    const kb = collectgarbage("count") - before;
    const us = Math.round((benchClock() - start) * 1000000);
    const count = writes - previous;
    const next = collectgarbage("count");
    for (let pass = 0; pass < 4; pass++) run();
    const extra = collectgarbage("count") - next;
    collectgarbage("restart");
    print(label, "writes", count, "KiB", kb, "next 4 passes KiB", extra, "us", us);
    if (kb > 2 || extra > 2) error("CSS motion allocated repeatedly: " + label);
    return count;
}
fade(0);
if (measure("idle", () => frames(4096)) !== 0) error("Idle motion wrote alpha");
if (measure("unchanged", () => { for (let i = 0; i < 4096; i++) fade(0); }) !== 0) error("Repeated target painted");
measure("visibility 256 x 16", () => {
    for (let i = 0; i < 256; i++) {
        fade(i % 2 === 0 ? 1 : 0);
        frames(16);
        if (visible !== (i % 2 === 0) || alpha !== (visible ? 1 : 0)) error("Incorrect final visibility");
    }
});
measure("reverse 1024 x 4", () => {
    for (let i = 0; i < 1024; i++) {
        fade(i % 2 === 0 ? 1 : 0);
        frames(4);
        if (!visible || alpha <= 0 || alpha >= 1) error("Reversal jumped to endpoint");
    }
});
frames(16);
measure("color 256 x 16", () => {
    for (let i = 0; i < 256; i++) {
        color.start(key, black, white, 0.25, "out");
        frames(16);
        if (color.running(key) || alpha !== 1) error("Color failed to settle");
    }
});
const previous = writes;
fade(1);
owner.dispose();
frames(16);
if (writes > previous + 1) error("Disposed tween painted");
