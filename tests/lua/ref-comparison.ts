import { computedSnapshot, bindingComputed } from "../../src/reactivity";
import { isRef, ref, shallowRef } from "../../src/reactivity";
import { computed, withReactiveScope } from "../../src/reactive-scope";
import { ok, type Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { protect } from "../../wow/protect";
import { secretSafeEquals } from "../../wow/secret-ref";
import { deepRef, structuralEquals } from "../../wow/structural-equals";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function setmetatable<T extends object>(this: void, table: T, meta: object): T;
declare function rawset(this: void, table: object, key: string, value: unknown): void;
declare const _G: object;

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

const runtime = createRuntime(() => () => {}, undefined, protect, { computedEquals: secretSafeEquals });
const scope = runtime.scope();

function settle() {
    runtime.frameJobs.step(true);
}

// shallowRef compares by identity: a new array with the same items notifies, the same array does not.
const list = shallowRef([1, 2]);
let listRuns = 0;
value(scope.watchEffect(() => { void list.value; listRuns++; }));
check(listRuns === 1, "An effect runs once when it is created");
list.value = [1, 2];
settle();
check(listRuns === 2, "shallowRef notifies for a new array with the same content");
const kept = list.value;
list.value = kept;
settle();
check(listRuns === 2, "shallowRef does not notify for the same array");
const flagged = shallowRef(1, { equals: false });
let flagRuns = 0;
value(scope.watchEffect(() => { void flagged.value; flagRuns++; }));
flagged.value = 1;
settle();
check(flagRuns === 2, "shallowRef takes the same options as ref");
check(ref(1).value === 1 && shallowRef("a").value === "a", "Both refs hold their value");

// deepRef keeps the old value when the content is the same.
const ids = deepRef([1, 2, 3]);
let idRuns = 0;
value(scope.watchEffect(() => { void ids.value; idRuns++; }));
const firstIds = ids.value;
ids.value = [1, 2, 3];
settle();
check(idRuns === 1 && ids.value === firstIds, "deepRef keeps the previous array for equal content");
ids.value = [1, 2, 4];
settle();
check(idRuns === 2 && ids.value[2] === 4, "deepRef notifies when an item changes");
ids.value = [1, 2];
settle();
check(idRuns === 3, "deepRef notifies when the length changes");
const settings = deepRef({ rows: [{ id: 1, on: true }, { id: 2, on: false }], tone: "#aabbcc" });
let settingRuns = 0;
value(scope.watchEffect(() => { void settings.value; settingRuns++; }));
settings.value = { tone: "#aabbcc", rows: [{ on: true, id: 1 }, { on: false, id: 2 }] };
settle();
check(settingRuns === 1, "Nested records compare without regard to key order");
settings.value = { rows: [{ id: 1, on: true }, { id: 2, on: true }], tone: "#aabbcc" };
settle();
check(settingRuns === 2, "A nested change notifies");

// Anything that is not plain data is compared by identity.
const native = setmetatable({ name: "frame" }, {});
const copy = setmetatable({ name: "frame" }, {});
check(structuralEquals(native, native) && !structuralEquals(native, copy), "A table with a metatable compares by identity");
check(!structuralEquals({ child: native }, { child: copy }) && structuralEquals({ child: native }, { child: native }),
    "A native object inside plain data is not walked");
check(!structuralEquals(() => 1, () => 1) && !structuralEquals(1, "1") && !structuralEquals(undefined, 0) && structuralEquals(undefined, undefined),
    "Functions and unlike primitives are not equal");
check(!structuralEquals({ a: 1 }, 1) && !structuralEquals(undefined, { a: 1 }), "Plain data is not equal to a primitive");

// A secret operand always counts as changed, even the same one.
const secret = { hidden: true };
rawset(_G, "issecretvalue", (candidate: unknown) => candidate === secret);
check(!structuralEquals(secret, secret) && !structuralEquals({ amount: secret }, { amount: secret }) && structuralEquals({ amount: 3 }, { amount: 3 }),
    "A secret value is never compared, and readable data still is");
rawset(_G, "issecretvalue", undefined);

// Size and depth limits answer "changed".
const many = [];
const alike = [];
for (let index = 0; index < 2100; index++) {
    many.push({ id: index });
    alike.push({ id: index });
}
check(!structuralEquals(many, alike) && structuralEquals(many.slice(0, 100), alike.slice(0, 100)), "A value past the table budget counts as changed");
let deep: Record<string, unknown> = { leaf: 1 };
let twin: Record<string, unknown> = { leaf: 1 };
for (let level = 0; level < 6; level++) {
    deep = { next: deep };
    twin = { next: twin };
}
check(structuralEquals(deep, twin), "Six levels of nesting compare by content");
for (let level = 0; level < 6; level++) {
    deep = { next: deep };
    twin = { next: twin };
}
check(!structuralEquals(deep, twin) && structuralEquals(deep, deep), "Twelve levels count as changed unless it is the same table");

// A computed value takes its own comparison.
const source = ref(1);
const parity = scope.computed(() => [source.value % 2, 7], { equals: structuralEquals });
const control = scope.computed(() => [source.value % 2, 7]);
let parityRuns = 0;
let controlRuns = 0;
value(scope.watchEffect(() => { value(computedSnapshot(parity)); parityRuns++; }));
value(scope.watchEffect(() => { value(computedSnapshot(control)); controlRuns++; }));
source.value = 3;
settle();
check(parityRuns === 1 && controlRuns === 2, "A computed with equals keeps its value, and one without follows the scope's comparison");
source.value = 4;
settle();
check(parityRuns === 2, "A computed with equals still notifies for a real change");
const pulse = ref(0);
const forced = scope.computed(() => pulse.value >= 0, { equals: false });
const quiet = scope.computed(() => pulse.value >= 0);
let forcedRuns = 0;
let quietRuns = 0;
value(scope.watchEffect(() => { value(computedSnapshot(forced)); forcedRuns++; }));
value(scope.watchEffect(() => { value(computedSnapshot(quiet)); quietRuns++; }));
pulse.value = 1;
settle();
check(forcedRuns === 2 && quietRuns === 1, "equals false makes every recomputation a change");
const named = scope.computed(() => 5, "named");
const optioned = scope.computed(() => 6, { name: "optioned" });
check(value(computedSnapshot(named)) === 5 && value(computedSnapshot(optioned)) === 6, "A name works as a string and in the options");
const results = bindingComputed(scope, () => ok([source.value % 2]), { equals: structuralEquals });
let resultRuns = 0;
value(scope.watchEffect(() => { value(results.result); resultRuns++; }));
source.value = 6;
settle();
check(resultRuns === 1, "computedResult takes the same comparison");

// The standalone computed reads the options too.
let standaloneRuns = 0;
withReactiveScope(scope, () => {
    const parityOfSource = computed(() => [source.value % 2], { equals: structuralEquals });
    value(scope.watchEffect(() => { value(computedSnapshot(parityOfSource)); standaloneRuns++; }));
    source.value = 8;
    settle();
});
check(standaloneRuns === 1, "The standalone computed takes the same options");

// isRef tells a ref from other values without reading it, and `"value" in` does read it.
const probe = ref<readonly number[]>([1]);
let membershipRuns = 0;
let isRefRuns = 0;
value(scope.watchEffect(() => { if ("value" in probe) membershipRuns++; }));
value(scope.watchEffect(() => { if (isRef(probe)) isRefRuns++; }));
probe.value = [2];
settle();
check(membershipRuns === 2, "A membership test on a ref reads it and subscribes the caller");
check(isRefRuns === 1, "isRef does not subscribe the caller");
const computedProbe = scope.computed(() => probe.value.length);
check(isRef(probe) && isRef(computedProbe) && isRef(shallowRef(1)) && isRef(deepRef(1)), "Refs, computed values and the new refs are recognized");
check(!isRef([1]) && !isRef({ value: 1 }) && !isRef(undefined) && !isRef(1) && !isRef("value"), "Arrays, records with a value key and primitives are not refs");

print("ref-comparison checks passed");
