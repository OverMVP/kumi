import { derived } from "../../src/reactivity";
import { createRuntime } from "../../src/runtime";
import { defineStore, readonly } from "@kumi/state";
import type { StatusBar } from "../../wow/frames";
import { createMeterSource } from "kumi/ui";
import { statusBarValue, bindStatusBar } from "../../wow/status-bar";
declare function error(this: void, msg: string): never;
const runtime = createRuntime(
    () => () => {},
    (fail) => error(fail.reason),
);
const owner = runtime.scope();
const bar = createMeterSource();
bar.set(5, 100, "blue");
const useHud = defineStore("meterTest", () => ({ power: readonly(bar.reading) }));
const hud = useHud(owner);
const live = hud.power;
let written: unknown, range: unknown;
const native = {
    SetMinMaxValues(_low: number, high: unknown) {
        range = high;
    },
    SetValue(amount: unknown) {
        written = amount;
    },
} as unknown as StatusBar;
const failed = bindStatusBar(owner, native, {
    min: 0,
    max: derived(() => hud.power?.max ?? 1),
    value: derived(() => hud.power?.value ?? 0),
});
if (failed) error(failed.reason);
let layouts = 0,
    amounts = 0,
    ranges = 0,
    tints = 0;
owner.report(
    owner.watchEffect(() => {
        void hud.power;
        layouts++;
    }),
);
owner.report(
    owner.watchEffect(() => {
        void hud.power?.value;
        amounts++;
    }),
);
owner.report(
    owner.watchEffect(() => {
        void hud.power?.max;
        ranges++;
    }),
);
owner.report(
    owner.watchEffect(() => {
        void hud.power?.color;
        tints++;
    }),
);
function check(l: number, a: number, r: number, t: number) {
    runtime.frameJobs.step(true);
    if (layouts !== l || amounts !== a || ranges !== r || tints !== t)
        error("Unexpected layout/amount/range/tint: " + layouts + "/" + amounts + "/" + ranges + "/" + tints);
}
check(1, 1, 1, 1);
for (let index = 6; index <= 55; index++) {
    bar.setValue(index);
    check(1, index - 4, 1, 1);
}
if (bar.reading.value !== live || live?.value !== 55) error("Reading replaced or stale");
bar.setValue(55);
check(1, 51, 1, 1);
bar.set(55, 150, "blue");
check(1, 51, 2, 1);
bar.set(55, 150, "yellow");
check(1, 51, 2, 2);
bar.setValue(statusBarValue(81));
check(1, 52, 2, 2);
if (written !== 81 || range !== 150) error("Native value and range");
bar.clear();
check(2, 53, 3, 3);
if (Number(written) !== 0 || Number(range) !== 1) error("Hidden state");
bar.setValue(50);
check(2, 53, 3, 3);
bar.set(50, 90, "red");
check(3, 54, 4, 4);
owner.dispose();
bar.setValue(60);
check(3, 54, 4, 4);
