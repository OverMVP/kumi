import { configureAnimations } from "../../animation/motion-policy";
import { useSpring } from "../../animation/spring";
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
const spring = withReactiveScope(scope, () => useSpring(() => target.value));
if (!spring.ok) error(spring.reason);
const x = spring.value;

function at(now: number) {
    time = now;
    runtime.frameJobs.step(true);
}

target.value = 100;
at(0);
at(40);
const turn = x.value;
check(turn > 0 && turn < 100, "the spring advances continuously");
target.value = -100;
at(40);
check(x.value === turn, "retargeting keeps the current position");
at(41);
check(x.value > turn, "retargeting keeps the previous velocity");
at(120);
check(x.value < turn && x.value > -100, "the spring slows and reverses toward the new target");
at(1400);
check(x.value === -100 && runtime.frameJobs.inspect().jobs.length === 0, "a settled spring stops scheduling frames");
target.value = 100;
at(1400);
at(1440);
reduced.value = true;
at(1440);
check(x.value === 100 && runtime.frameJobs.inspect().jobs.length === 0, "reduced motion settles an active spring");
target.value = 20;
at(1500);
check(x.value === 20, "reduced motion applies later targets immediately");
scope.dispose();
configureAnimations({});
print("spring animation: 7 checks passed");
