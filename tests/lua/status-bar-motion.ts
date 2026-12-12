import type { RuntimeScope, StatusBarValue } from "../../src";
import { ok } from "../../src/result";
import { ref } from "../../state";
import type { StatusBar } from "../../wow/frames";
import { bindStatusBar, statusBarValue } from "../../wow/status-bar";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;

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
print("Status Bar native range interpolation, reset and Reduce Motion passed");
