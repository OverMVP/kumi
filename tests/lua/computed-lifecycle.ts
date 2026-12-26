import { ref } from "../../src/reactivity";
import type { Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { protect } from "../../wow/protect";
import { secretSafeEquals } from "../../wow/secret-ref";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

const runtime = createRuntime(() => () => {}, undefined, protect, { computedEquals: secretSafeEquals });
const scope = runtime.scope();

// A read outside any subscriber caches until a dependency is written.
const source = ref(1);
let sourceRuns = 0;
const doubled = scope.computed(() => {
    sourceRuns++;
    return source.value * 2;
});
check(value(doubled.result) === 2 && value(doubled.result) === 2 && sourceRuns === 1, "A read without subscribers is cached");
source.value = 2;
check(sourceRuns === 1, "A write does not run a computed value until it is read");
check(value(doubled.result) === 4 && value(doubled.result) === 4 && sourceRuns === 2, "A written dependency recomputes once on the next read");

// A chain of computed values follows its source while an effect reads it.
const base = ref(1);
let innerRuns = 0;
let outerRuns = 0;
const inner = scope.computed(() => {
    innerRuns++;
    return base.value + 1;
});
const outer = scope.computed(() => {
    outerRuns++;
    return value(inner.result) * 10;
});
let seen = 0;
const stop = value(scope.watchEffect(() => {
    seen = value(outer.result);
}));
check(seen === 20 && innerRuns === 1 && outerRuns === 1, "An effect reads a chain of computed values once");
base.value = 2;
runtime.frameJobs.step(true);
check(seen === 30 && innerRuns === 2 && outerRuns === 2, "A subscribed chain follows its source");

// The last subscriber leaving unlinks the whole chain and marks it for a full run, though nothing was written.
stop();
check(value(outer.result) === 30 && innerRuns === 3 && outerRuns === 3, "A computed value that lost its last subscriber runs again with its dependencies");
check(value(outer.result) === 30 && innerRuns === 3 && outerRuns === 3, "The run links it again, so the next read is cached");
base.value = 3;
check(value(outer.result) === 40 && innerRuns === 4 && outerRuns === 4, "A relinked chain follows its source");

// A computed value stays linked while any subscriber reads it.
const shared = ref(1);
let sharedRuns = 0;
const twice = scope.computed(() => {
    sharedRuns++;
    return shared.value * 2;
});
let first = 0;
let second = 0;
const stopFirst = value(scope.watchEffect(() => {
    first = value(twice.result);
}));
const stopSecond = value(scope.watchEffect(() => {
    second = value(twice.result);
}));
check(first === 2 && second === 2 && sharedRuns === 1, "Two effects share one computed run");
stopFirst();
check(value(twice.result) === 2 && sharedRuns === 1, "One remaining subscriber keeps the computed value linked");
shared.value = 2;
runtime.frameJobs.step(true);
check(second === 4 && first === 2 && sharedRuns === 2, "The remaining subscriber still follows the source");
stopSecond();
check(value(twice.result) === 4 && sharedRuns === 3, "The last subscriber leaving purges the computed value");

// A dependency dropped by a rerun is released.
const flag = ref(true);
const gated = ref(1);
let gatedRuns = 0;
const gate = scope.computed(() => {
    gatedRuns++;
    return gated.value + 100;
});
let gateSeen = 0;
value(scope.watchEffect(() => {
    gateSeen = flag.value ? value(gate.result) : -1;
}));
check(gateSeen === 101 && gatedRuns === 1, "A branch reads the computed value");
flag.value = false;
runtime.frameJobs.step(true);
check(gateSeen === -1, "The branch stops reading it");
gated.value = 2;
runtime.frameJobs.step(true);
check(gatedRuns === 1, "A write to a released computed value runs nothing");
flag.value = true;
runtime.frameJobs.step(true);
check(gateSeen === 102 && gatedRuns === 2, "Reading it again runs it with the current value");

// A forced write reaches a computed value that nothing subscribes to.
const forced = ref(1, { equals: false });
const copy = scope.computed(() => forced.value);
const before = copy.result;
check(copy.result === before, "An unforced read keeps its result");
forced.value = 1;
check(copy.result !== before && value(copy.result) === 1, "A forced write gives the computed value a new result");

scope.dispose();
check(!scope.computed(() => 1).result.ok, "A disposed scope creates closed values");
print("computed-lifecycle: ok");
