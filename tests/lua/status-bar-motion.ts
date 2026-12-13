import type { RuntimeScope, StatusBarValue } from "../../src";
import { fail, ok, type Result } from "../../src/result";
import { ref } from "../../state";
import type { StatusBar } from "../../wow/frames";
import { bindStatusBar, statusBarValue } from "../../wow/status-bar";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function collectgarbage(this: void, action: "collect" | "stop" | "restart" | "count"): number;

loadstring("Enum = { StatusBarInterpolation = { ExponentialEaseOut = 1 } }")();

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

let repaint: (() => unknown) | undefined;
const scope = {
    watchEffect: (run: () => unknown) => {
        repaint = run;
        run();
        return ok(() => undefined);
    },
} as unknown as RuntimeScope;

let rangeMotion: number | undefined;
let valueMotion: number | undefined;
let rangeWrites = 0;
const bar = {
    SetMinMaxValues(_min: number, _max: number, motion?: number) {
        rangeMotion = motion;
        rangeWrites += 1;
    },
    SetValue(_value: number, motion?: number) {
        valueMotion = motion;
    },
} as unknown as StatusBar;
const max = ref<StatusBarValue>(statusBarValue(100));
const value = ref<StatusBarValue>(statusBarValue(20));
const resetKey = ref(0);
let reduce = false;

bindStatusBar(scope, bar, { min: 0, max, value, resetKey, smooth: true, smoothRange: true }, () => reduce);
check(rangeMotion === undefined && valueMotion === undefined, "initial native range and fill snap");

max.value = statusBarValue(120);
value.value = statusBarValue(40);
repaint?.();
check(rangeMotion === 1 && valueMotion === 1, "animate new native range and value for the same source");

resetKey.value++;
repaint?.();
check(rangeMotion === undefined && valueMotion === undefined && rangeWrites === 3, "snap both when the source changes");

max.value = statusBarValue(150);
value.value = statusBarValue(90);
repaint?.();
reduce = true;
repaint?.();
check(rangeMotion === undefined && valueMotion === undefined && rangeWrites === 5, "Reduce Motion snaps both while animating");

reduce = false;
bindStatusBar(scope, bar, { min: 0, max, value, resetKey, smooth: true }, () => reduce);
max.value = statusBarValue(160);
repaint?.();
check(rangeMotion === undefined && valueMotion === undefined, "existing bars snap when their range changes");

const invalid = fail("waiting for health");
const pending = ref<Result<StatusBarValue>>(invalid);
const before = rangeWrites;
bindStatusBar(scope, bar, { min: 0, max, value: pending, resetKey: ref(ok(0)) });
check(repaint?.() === invalid && before === rangeWrites, "Forward binding failures before writing any part of the bar");
pending.value = ok(statusBarValue(60));
check(repaint?.() === undefined && rangeWrites === before + 1, "Recover a wrapped value and numeric result key");

const numeric = ref(0);
bindStatusBar(scope, bar, { min: 0, max: ref(300), value: numeric, resetKey });
collectgarbage("collect");
collectgarbage("stop");
const start = collectgarbage("count");
for (let i = 1; i <= 256; i++) {
    numeric.value = i;
    repaint?.();
}
const allocated = collectgarbage("count") - start;
collectgarbage("restart");
check(allocated === 0, "Numeric status bar updates should not allocate success wrappers");
print("Status Bar native range interpolation, reset and Reduce Motion passed");
