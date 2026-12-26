import type { FrameStep } from "../../src/frame-scheduler";
import { deferStoreWatches } from "../../state/setup-store-persistence";
import { followRef, watch, withReactiveScope } from "../../src/reactive-scope";
import { ref } from "../../src/reactivity";
import type { Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

let step: FrameStep | undefined;
const runtime = createRuntime(() => () => {}, undefined, undefined, {
    driver: {
        start(next) {
            step = next;
            return () => { if (step === next) step = undefined; };
        },
    },
});

function tick() {
    for (let guard = 0; guard < 8 && step !== undefined; guard++) step();
}

function take<Value>(result: Result<Value>): Value {
    if (!result.ok) error(result.reason);
    return result.value;
}

const scope = runtime.scope();
const size = ref(10);
let initialReads = 0;
const follower = take(withReactiveScope(scope, () => followRef(() => {
    initialReads++;
    return size.value * 2;
})));
check(initialReads === 1, "The owned effect reads the initial value once");
check(follower.value === 20, "The ref holds the value of the getter at creation");
size.value = 11;
tick();
check(follower.value === 22, "The ref follows the getter");

// Readers are notified for a change and not for a write that leaves the value as it was.
let reads = 0;
withReactiveScope(scope, () => scope.watchEffect(() => { reads += 1; follower.value; }));
tick();
reads = 0;
size.value = 11;
tick();
check(reads === 0, "A source write that leaves the value unchanged does not notify readers");
size.value = 12;
tick();
check(reads === 1 && follower.value === 24, "A changed value notifies a reader once");

// A getter that rebuilds a list keeps its readers quiet when the content is the same.
const names = ref(["a", "b"]);
const unrelated = ref(0);
function sameItems(previous: readonly string[], next: readonly string[]) {
    if (previous.length !== next.length) return false;
    for (let i = 0; i < previous.length; i++) if (previous[i] !== next[i]) return false;
    return true;
}
const plain = take(withReactiveScope(scope, () => followRef(() => { unrelated.value; return [...names.value]; })));
const stable = take(withReactiveScope(scope, () => followRef(() => { unrelated.value; return [...names.value]; }, { equals: sameItems })));
let plainReads = 0, stableReads = 0;
withReactiveScope(scope, () => {
    scope.watchEffect(() => { plainReads += 1; plain.value; });
    scope.watchEffect(() => { stableReads += 1; stable.value; });
});
tick();
plainReads = 0; stableReads = 0;
const kept = stable.value;
unrelated.value = 1;
tick();
check(plainReads === 1, "Without equals a rebuilt list notifies its readers");
check(stableReads === 0 && stable.value === kept, "With equals the same content keeps the list and its readers quiet");
names.value = ["a", "c"];
tick();
check(stableReads === 1 && stable.value[1] === "c", "With equals a different content is delivered");

// The first read is untracked: a reader that creates the ref while it runs does not subscribe to the getter.
const source = ref(1);
let outerRuns = 0;
let created: { readonly value: number } | undefined;
withReactiveScope(scope, () => scope.watchEffect(() => {
    outerRuns += 1;
    if (created === undefined) created = take(withReactiveScope(scope, () => followRef(() => source.value)));
}));
tick();
outerRuns = 0;
source.value = 2;
tick();
check(outerRuns === 0, "Creating the ref inside a reader does not subscribe that reader to the getter");
check(created?.value === 2, "The ref created inside a reader still follows");

// A disposed scope stops the following; outside any scope the ref keeps the first value.
const child = scope.fork();
const owned = take(withReactiveScope(child, () => followRef(() => source.value)));
check(child.dispose().ok, "The child scope disposes");
source.value = 3;
tick();
check(owned.value === 2, "A ref stops following when its scope is disposed");
const loose = followRef(() => source.value);
source.value = 4;
tick();
check(loose.value === 3, "Outside a scope the ref holds the value read at creation");

const delayed = scope.fork();
const hydrate = deferStoreWatches(delayed);
const level = ref(3);
let calls = 0;
let last = 0;
let before: number | undefined;
const snapshot = take(withReactiveScope(delayed, () => {
    take(watch(level, (next, previous) => {
        calls++;
        last = next;
        before = previous;
    }, { immediate: true, equals: (a, b) => Math.floor(a) === Math.floor(b) }));
    return followRef(() => level.value * 2);
}));
check(snapshot.value === 6 && calls === 0, "A deferred follower supplies a snapshot before hydration");
level.value = 5;
hydrate();
check(snapshot.value === 10 && calls === 1 && last === 5 && before === undefined, "Watch starts with hydrated data");
level.value = 5.5;
tick();
check(calls === 1 && snapshot.value === 11, "Direct watch respects equality");
level.value = 7;
check(snapshot.value === 11, "Changes stay queued");
tick();
check(calls === 2 && last === 7 && before === 5, "Previous is the last delivered value");
delayed.dispose();
level.value = 8;
tick();
check(calls === 2 && snapshot.value === 14, "Both subscriptions stop at disposal");
const doubled = scope.computed(() => level.value * 2);
let seen = 0;
const stop = take(scope.watch(doubled, result => { seen = take(result); }, true));
stop();
level.value = 9;
tick();
check(seen === 16, "Watch preserves computed results and supports cancellation");
check(!scope.watch(level, () => ({ ok: false, reason: "rejected" }), true).ok, "Immediate failure is reported");

print("follow-ref checks passed");
