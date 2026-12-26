import { computedSnapshot } from "../../src/reactivity";
import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { createFrameSource, createSharedComputed, createSharedSource, currentScope, ref, type Lifetime } from "@kumi/core";
import { protect } from "../../wow/protect";

declare function assert(this: void, value: boolean, reason: string): asserts value;
declare function print(this: void, message: string): void;

const runtime = createRuntime(() => () => {}, failure => { throw new Error(failure.reason); }, protect);
function setup<T>(scope: Lifetime, run: (this: void) => T) {
    const result = withReactiveScope(scope, run);
    if (!result.ok) throw new Error(result.reason);
    return result.value;
}
const owner = runtime.scope();
const a = owner.fork();
const b = owner.fork();
let reads = 0, subscriptions = 0, disposed = 0, revision = 0;
let change: (this: void) => void = () => {};
let reset: (this: void, value: number) => void = () => {};
const useAura = setup(owner, () => createFrameSource<number, number>({
    label: "aura", work: { priority: "urgent" },
    read: key => { reads++; return key + revision; },
    subscribe: (key, invalidate, clear) => {
        subscriptions++;
        currentScope()?.onDispose(() => { disposed++; });
        if (key === 7) { change = invalidate; reset = clear; }
    },
}));
const icon = setup(a, () => useAura(7));
const texture = setup(b, () => useAura(7));
const other = setup(b, () => useAura(9));
function verify(expected: number, live: number, value: number) {
    assert(reads === expected && subscriptions - disposed === live && texture.value === value, "Read, lifetime or owner invalidation");
}
assert(icon === texture && other !== texture, "Only identical keys share a source");
verify(2, 2, 7);
change(); change(); revision++;
a.dispose();
runtime.frameJobs.step(true);
verify(3, 2, 8);
reset(0);
verify(3, 2, 0);
runtime.frameJobs.step(true);
verify(4, 2, 8);
change();
b.dispose();
runtime.frameJobs.step(true);
verify(4, 0, 8);
const c = runtime.scope();
const next = setup(c, () => useAura(7));
assert(next !== texture, "Last release must evict a key");
const scale = ref(2);
let runs = 0;
const scaled = setup(owner, () => createSharedComputed((id: number) => { runs++; return id * scale.value; }));
const left = setup(c, () => scaled(7));
const right = setup(c, () => scaled(7));
function readBoth(expected: number, count: number) {
    const one = computedSnapshot(left), two = computedSnapshot(right);
    assert(one.ok && two.ok && one.value === expected && two.value === expected && runs === count, "One computation per revision");
}
readBoth(14, 1);
scale.value = 3;
readBoth(21, 2);
let retry = false;
const standalone = createRuntime(() => () => {}).scope();
const source = setup(standalone, () => createSharedSource((id: number) => {
    if (!retry) throw new Error("temporarily unavailable");
    return id;
}));
assert(!withReactiveScope(c, () => source(1)).ok, "Propagate setup error");
retry = true;
assert(setup(c, () => source(1)) === 1, "Failed setup must release key");
standalone.dispose();
change();
owner.dispose();
runtime.frameJobs.step(true);
verify(5, 0, 8);
assert(!withReactiveScope(c, () => useAura(7)).ok, "Disposed owner cannot revive");
c.dispose();
print("Shared source lifecycle, failure, coalescing and computed invalidation OK");
