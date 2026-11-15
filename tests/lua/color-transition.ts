import { createColorTransitions } from "../../animation/color-transition";
import type { FrameStep } from "../../src/frame-scheduler";
import { fail } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import type { RGBA } from "../../utils/colors";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;

function check(condition: unknown, message: string) {
    if (!condition) error(message);
}

let step: FrameStep | undefined;
let time = 0;
const runtime = createRuntime(() => () => {}, undefined, protect, {
    driver: { start(run) {
        step = run;
        return () => { if (step === run) step = undefined; };
    } },
});

function frame(seconds: number) {
    time += seconds;
    const run = step;
    if (run && run() === undefined && step === run) step = undefined;
}
function close(actual: number, expected: number) { return Math.abs(actual - expected) < 0.0001; }

interface Region { last: RGBA; writes: number }
const hidden: RGBA = [0, 0, 0, 0];
const shown: RGBA = [1, 1, 1, 1];
function region(): Region { return { last: [...hidden], writes: 0 }; }

const owner = runtime.scope();
const driver = createColorTransitions(owner, {
    now: () => time,
    maxStep: 1 / 30,
    paint: (target: Region, value) => {
        target.writes++;
        target.last = [...value];
    },
});

const first = region();
const second = region();
driver.start(first, hidden, hidden, 0.1, "out");
check(first.writes === 1 && !driver.running(first) && step === undefined, "Equal endpoints paint without scheduling");
driver.start(first, hidden, shown, 0.1, "out");
driver.start(second, hidden, shown, 0.1, "linear");
check(driver.count() === 2 && second.writes === 0, "Different targets share the frame budget");
frame(0.1);
check(close(first.last[0], 1 - (2 / 3) ** 3) && close(second.last[3], 1 / 3), "Long frames clamp elapsed and use cubic easing");

driver.start(first, hidden, shown, 1, "linear");
frame(1 / 30);
check(close(first.last[0], 1 - (1 / 3) ** 3), "A repeated destination preserves the current curve and duration");
const mid = first.last[0];
driver.start(first, hidden, hidden, 0.1, "linear");
frame(0.02);
check(close(first.last[0], mid * 0.8), "Retarget starts at the drawn value");
driver.finish(first);
check(first.last[3] === 0 && !driver.running(first), "Finish preserves exact zero alpha");
driver.flush();
check(second.last[3] === 1 && driver.count() === 0 && step === undefined, "Flush paints the final endpoints and releases the budget");

driver.start(first, hidden, shown, 0.1, "in");
const writes = first.writes;
driver.cancel(first);
frame(1);
check(first.writes === writes && step === undefined, "Cancelling does not draw an endpoint");

driver.start(first, hidden, shown, 0.04, "inOut");
driver.advance(0.02);
check(close(first.last[0], 0.5), "Deterministic compatibility tick uses the same channel step");
owner.dispose();
frame(1);
check(close(first.last[0], 0.5) && step === undefined && driver.count() === 0, "Scope disposal releases active animation");

const validationOwner = runtime.scope();
const invalid = [0, -1, Infinity, Number.NaN];
for (const maxStep of invalid) {
    const invalidDriver = createColorTransitions(validationOwner, { now: () => time, maxStep, paint: () => {} });
    check(invalidDriver.start(first, hidden, shown, 1, "linear")?.ok === false
        && invalidDriver.count() === 0 && step === undefined, "Invalid maximum steps never queue work");
}

let reject: "ordinary" | "reentrant" | undefined;
let brokenClock = false;
let throwingClock = false;
const checked = createColorTransitions(validationOwner, {
    now: () => {
        if (throwingClock) error("thrown color clock");
        return brokenClock ? Infinity : time;
    },
    maxStep: 1 / 30,
    paint: (target: Region, color) => {
        const mode = reject;
        reject = undefined;
        if (mode === "reentrant") checked.start(target, target.last, [0, 1, 0, 0], 0.1, "linear");
        if (mode !== undefined) return fail("Color paint failed");
        target.last = [...color];
    },
});
const validated = region();
check(checked.start(validated, hidden, shown, 0, "linear") === undefined && validated.last[3] === 1
    && step === undefined, "Zero duration draws immediately");
check(checked.start(validated, hidden, shown, Infinity, "linear")?.ok === false
    && checked.count() === 0 && step === undefined, "Infinite duration cannot occupy the queue");
checked.start(validated, shown, hidden, 0.1, "linear");
for (const duration of [-1, Infinity, Number.NaN]) {
    check(checked.start(validated, shown, shown, duration, "linear")?.ok === false && checked.running(validated),
        "Invalid timing preserves an existing transition");
}
check(checked.start(validated, [1, Infinity, 0, 0], shown, 1, "linear")?.ok === false
    && checked.retarget(validated, [0, 0, Number.NaN, 0])?.ok === false
    && checked.running(validated), "Nonfinite source and destination channels leave the valid track in place");
frame(0.02);
check(close(validated.last[3], 0.8), "Existing finite destination still advances");
reject = "ordinary";
frame(0.02);
check(!checked.running(validated) && step === undefined, "Failed drawing retires its track");
checked.start(validated, shown, hidden, 0.1, "linear");
reject = "reentrant";
frame(0.02);
check(checked.running(validated) && step !== undefined, "Failed drawing leaves a newly requested replacement queued");
frame(0.02);
checked.finish(validated);
check(validated.last[1] === 1 && validated.last[3] === 0 && step === undefined, "The replacement completes independently");

checked.start(validated, hidden, shown, 0.1, "linear");
brokenClock = true;
frame(0.02);
check(!checked.running(validated) && step === undefined, "An unusable live clock retires the queued track");
brokenClock = false;
checked.start(validated, hidden, shown, 0.1, "linear");
throwingClock = true;
const thrown = checked.start(validated, hidden, [0, 0, 1, 1], 0.1, "linear");
check(thrown?.reason.includes("thrown color clock") && checked.running(validated),
    "A synchronous clock exception returns a failure and preserves the valid track");
frame(0.02);
check(!checked.running(validated) && step === undefined && runtime.errors.value?.reason.includes("thrown color clock"),
    "A deferred clock exception retires and reports the queued track");
validationOwner.dispose();
