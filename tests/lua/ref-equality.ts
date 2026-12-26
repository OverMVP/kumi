import { computedSnapshot } from "../../src/reactivity";
import type { FrameStep } from "../../src/frame-scheduler";
import { ref } from "../../src/reactivity";
import { watch, withReactiveScope } from "../../src/reactive-scope";
import { createRuntime } from "../../src/runtime";
import type { SecretValue } from "../../wow/native";
import { protect } from "../../wow/protect";
import { nativeRef, secretSafeEquals } from "../../wow/secret-ref";

type NativeNumber = number | SecretValue<number>;
declare const _G: { issecretvalue?: (this: void, value: unknown) => boolean };
declare function setmetatable(this: void, value: object, meta: { __eq: (this: void) => never }): object;
declare function rawequal(this: void, previous: unknown, next: unknown): boolean;
declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function collectgarbage(this: void, action: "collect" | "stop" | "restart" | "count"): number;

let checks = 0;
function check(condition: boolean, message: string) {
    checks++;
    if (!condition) error(message);
}

function harness() {
    let step: FrameStep | undefined;
    const failures: string[] = [];
    const runtime = createRuntime(() => () => {}, failure => failures.push(failure.reason), protect, {
        computedEquals: secretSafeEquals,
        driver: {
            start(next) {
                step = next;
                return () => { step = undefined; };
            },
        },
    });
    function flush() {
        if (step && step() === undefined) step = undefined;
    }
    return { scope: runtime.scope(), flush, failures };
}

function checkWatchOptions() {
    const { scope, flush, failures } = harness();
    const normal = ref(false);
    const legacy: { previous?: boolean }[] = [];
    const configured: { previous?: boolean }[] = [];
    let runs = 0;
    check(scope.watchEffect(() => {
        if (normal.value) runs++;
        else runs--;
    }).ok, "observe ordinary ref");
    check(scope.watch(() => normal.value, (_value, previous) => { legacy.push({ previous }); }, true).ok, "legacy immediate watch");
    const setup = withReactiveScope(scope, () => watch(() => normal.value, (_value, previous) => {
        configured.push({ previous });
    }, { immediate: true }));
    check(setup.ok && setup.value.ok, "context watch accepts equivalent immediate options");
    normal.value = false;
    flush();
    check(runs === -1, "default ref suppresses equal writes");
    normal.value = true;
    flush();
    check(legacy.length === 2 && configured.length === 2
        && legacy[0].previous === undefined && configured[0].previous === undefined
        && legacy[1].previous === false && configured[1].previous === false, "watch keeps the prior false value");

    const pulse = ref(0, { equals: false });
    let ordinaryUpdates = 0;
    check(scope.watch(() => pulse.value, () => { ordinaryUpdates++; }, false).ok, "watch keeps the legacy false option");
    let updates = 0;
    check(scope.watch(() => pulse.value, (value, previous) => {
        if (value === 0 && previous === 0) updates++;
    }, { equals: false }).ok, "watch tracked reevaluations");
    pulse.value = 0;
    flush();
    check(updates === 1, "both ref and watch treat equals false as always changed");
    check(ordinaryUpdates === 0, "default watch skips equivalent reevaluations and respects immediate false");

    let latestPrevious: number | undefined;
    check(scope.watch(() => pulse.value, (_value, previous) => {
        latestPrevious = previous;
    }, { equals: (previous, next) => (next - previous) % 10 === 0 }).ok, "watch registers a custom comparator");
    pulse.value = 10;
    flush();
    check(latestPrevious === undefined, "custom comparison skips an equivalent value");
    pulse.value = 1;
    flush();
    check(latestPrevious === 0, "comparator and callback keep the last observed change");
    check(failures.length === 0 && scope.dispose().ok, "ordinary watchers leave no errors");
}

function checkProtectedResult() {
    const previousIsSecret = _G.issecretvalue;
    const ordinary = protect(() => false);
    _G.issecretvalue = value => rawequal(value, false);
    const opaque = protect(() => false);
    const { scope } = harness();
    const readCount = ref(0);
    const computed = scope.computed(() => readCount.value === 0 ? false : readCount.value === 1);
    const first = computedSnapshot(computed);
    readCount.value = 1;
    const second = computedSnapshot(computed);
    readCount.value = 2;
    const third = computedSnapshot(computed);
    _G.issecretvalue = previousIsSecret;
    check(ordinary.ok && opaque.ok && rawequal(opaque.value, false), "protect preserves native returns");
    check(!rawequal(opaque, ordinary), "a marked native scalar never enters the portable result cache");
    check(rawequal(protect(() => false), ordinary), "plain false keeps the cached result");
    check(first.ok && rawequal(first.value, false) && !rawequal(first, ordinary), "computed accepts an opaque first read");
    check(second.ok && rawequal(second.value, true), "computed accepts a readable update");
    check(third.ok && rawequal(third.value, false) && !rawequal(third, ordinary), "computed accepts an opaque update");
    check(scope.dispose().ok, "release the native computed scope");
}

checkProtectedResult();

function checkSecretRef() {
    const { scope, flush, failures } = harness();
    const meta = { __eq: () => error("secret values cannot be compared") };
    const first = setmetatable({}, meta) as SecretValue<number>;
    const second = setmetatable({}, meta) as SecretValue<number>;
    const previousIsSecret = _G.issecretvalue;
    _G.issecretvalue = value => rawequal(value, first) || rawequal(value, second);

    const standard = ref(first);
    check(!protect(() => { standard.value = second; }).ok, "mock secret operands fail on default comparison");
    check(secretSafeEquals(0, 0) && !secretSafeEquals(first, 0) && !secretSafeEquals(0, second),
        "the WoW comparator preserves ordinary equality and checks both operands");

    for (const value of [nativeRef<number>(first), ref<NativeNumber>(first, { equals: secretSafeEquals })]) {
        const received: NativeNumber[] = [];
        check(scope.watch(() => value.value, next => {
            received.push(next);
        }, { immediate: true, equals: secretSafeEquals }).ok, "mount secret-safe watcher");
        value.value = second;
        flush();
        value.value = second;
        flush();
        check(received.length === 3 && rawequal(received[0], first)
            && rawequal(received[1], second) && rawequal(received[2], second), "every secret write reaches the sink unchanged");
    }
    _G.issecretvalue = previousIsSecret;
    check(failures.length === 0 && scope.dispose().ok, "native refs and watchers avoid secret comparison");
}

/** A signal cell keeps its value in the array part and reserves its four graph keys, so writes never rehash it. */
function checkCellShape() {
    const count = 1000;
    const cells: { value: number }[] = [];
    collectgarbage("collect");
    const empty = collectgarbage("count");
    for (let index = 0; index < count; index++) cells.push(ref(index));
    collectgarbage("collect");
    const bytes = (collectgarbage("count") - empty) * 1024 / count;
    check(bytes < 260, "A signal cell stays within one small hash part");
    const { scope } = harness();
    for (const cell of cells) scope.watchEffect(() => { cell.value; });
    collectgarbage("collect");
    collectgarbage("stop");
    const before = collectgarbage("count");
    for (let round = 1; round <= 3; round++) for (const cell of cells) cell.value = cell.value + round;
    const grown = collectgarbage("count") - before;
    collectgarbage("restart");
    check(grown < 64, "The first writes to observed signal cells do not rehash them");
}

checkWatchOptions();
checkSecretRef();
checkCellShape();
print(checks + " checks, 0 failed");
