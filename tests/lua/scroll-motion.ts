import { configureAnimations } from "../../animation/motion-policy";
import { createScrollMotion } from "../../animation/scroll-motion";
import { createRuntime } from "../../src/runtime";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

let time = 0;
const runtime = createRuntime(() => () => {}, undefined, undefined, {
    driver: { nowMs: () => time, start: () => () => {} },
});
const scope = runtime.scope();
let offset = 0;
let limit = 180;
const host = {
    smooth: true,
    readOffset: () => offset,
    readRange: () => limit,
    applyOffset: (next: number) => { offset = next; },
};
const scroll = createScrollMotion(scope, host);
function expect(ms: number, position: number, label: string) {
    time = ms;
    runtime.frameJobs.step(true);
    if (Math.abs(offset - position) > 0.0001) error(label + " got " + offset);
}

scroll.wheel(-1);
expect(70, 26.25, "default 140ms cubic curve");
expect(140, 30, "one notch");
let seconds = 0.32;
let reduced = false;
configureAnimations({ motion: () => reduced ? "reduced" : "full", scrollDuration: () => seconds });
scroll.wheel(-1);
seconds = 0.1;
expect(300, 56.25, "changing a setting preserves the current movement");
expect(460, 60, "slow movement completed");
scroll.wheel(-1);
expect(510, 86.25, "the next input uses the shorter duration");
scroll.wheel(-1);
expect(610, 120, "rapid wheel steps accumulate");
scroll.wheel(1);
expect(660, 93.75, "reverse wheel");
scroll.setOffset(0);
expect(715, 0, "an explicit reset cancels motion");
seconds = 0;
scroll.wheel(-2);
expect(715, 60, "zero duration is immediate");
seconds = 0.24;
scroll.wheel(-1);
reduced = true;
expect(725, 90, "reduced motion finishes an active movement");
scroll.wheel(-1);
expect(725, 120, "reduced motion overrides the preference");
reduced = false;
scroll.wheel(-2);
limit = 135;
expect(965, 135, "a shrinking list clamps an in-flight target");
scroll.wheel(1);
scroll.cancel();
expect(1240, 135, "hidden viewport");
configureAnimations({});
scroll.wheel(1);
expect(1310, 108.75, "resetting preferences restores 140ms");
scope.dispose();
expect(1500, 108.75, "disposal cancels the last movement");
print("scroll motion: default and live duration, wheel bursts, cancellation and reduced motion passed");
