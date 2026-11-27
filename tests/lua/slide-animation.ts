import { configureAnimations } from "../../animation/motion-policy";
import { useSlide } from "../../animation/slide";
import { withReactiveScope } from "../../src/reactive-scope";
import { ref } from "../../src/reactivity";
import { createRuntime } from "../../src/runtime";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

let time = 0;
const runtime = createRuntime(() => () => {}, undefined, undefined, {
    driver: { nowMs: () => time, start: () => () => {} },
});
const scope = runtime.scope();
const target = ref(0);
const reduced = ref(false);
configureAnimations({ motion: () => reduced.value ? "reduced" : "full" });

const slide = withReactiveScope(scope, () => useSlide(() => target.value, { duration: 0.1, ease: "linear" }));
if (!slide.ok) error(slide.reason);
const x = slide.value;

function at(now: number) {
    time = now;
    runtime.frameJobs.step(true);
}

check(x.value === 0, "the initial position is applied without motion");
target.value = 20;
at(0);
at(50);
check(x.value === 10, "the slide reaches the midpoint after half its duration");
target.value = 0;
at(50);
at(100);
check(x.value === 5, "a reversal continues from the currently drawn position");
reduced.value = true;
at(100);
check(x.value === 0, "enabling reduced motion snaps a running slide to its destination");
target.value = 30;
at(100);
check(x.value === 30, "reduced motion applies later targets immediately");
reduced.value = false;
target.value = 50;
at(100);
at(150);
check(x.value === 40, "disabling reduced motion restores animations");
scope.dispose();
at(200);
check(x.value === 40 && runtime.frameJobs.inspect().jobs.length === 0, "disposing the scope retires a running slide");

configureAnimations({});
print("slide animation: 7 checks passed");
