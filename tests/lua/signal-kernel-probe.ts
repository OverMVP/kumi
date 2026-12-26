import { computedSnapshot, bindingComputed } from "../../src/reactivity";
import { ref, type ReadonlyRef, type Ref } from "../../src/reactivity";
import type { Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { readLayoutValue } from "../../wow/layout-view";
import { nativeRef } from "../../wow/secret-ref";
import { protect } from "../../wow/protect";
import { createStore } from "../../state/store-bindings";

declare function assert(this: void, value: unknown, message?: string): void;
declare const MOCK_SECRETS: Record<string, boolean>;

class Plain {
    constructor(public value: number) {}
}

class Accessor {
    reads = 0;
    constructor(private current: number) {}
    get value() {
        this.reads++;
        return this.current;
    }
    set value(next: number) { this.current = next; }
}

const table = { value: 42 };
const plain = new Plain(42);
const custom = new Accessor(42);
const signal = ref(42);
const write = ref(42);
const every = ref(42, { equals: false });
const compared = ref(42, { equals: (old, next) => old === next });
const store = createStore<{ value: number }>(() => 42);
const field = store.field("value");
const insets = [1, 2, 3, 4];
const runtime = createRuntime(() => () => {}, undefined, protect);

export function semanticControls(this: void) {
    const scope = runtime.scope();
    const seen: (number | boolean | string | undefined)[] = [];
    const value = ref<number | boolean | string | undefined>(undefined);
    const unconditional = ref(false, { equals: false });
    const customCompare = ref(42, { equals(previous, next) {
        assert(previous === 42);
        assert(next !== 99, "comparator failed");
        return next < 50;
    } });
    assert(value.value === undefined);
    const invalidations = { count: 0 };
    const effect = scope.watchEffect(() => {
        invalidations.count++;
        seen[0] = value.value;
        const ignored = unconditional.value;
        if (ignored) seen[1] = ignored;
    });
    assert(effect.ok && invalidations.count === 1);
    value.value = false;
    runtime.frameJobs.step();
    assert(seen[0] === false);
    value.value = 0;
    runtime.frameJobs.step();
    assert(seen[0] === 0);
    value.value = "";
    runtime.frameJobs.step();
    assert(seen[0] === "");
    value.value = undefined;
    runtime.frameJobs.step();
    assert(seen[0] === undefined);
    const before = invalidations.count;
    unconditional.value = false;
    runtime.frameJobs.step();
    assert(invalidations.count === before + 1);
    const first = { name: "same" };
    const identity = ref(first);
    assert(identity.value === first);
    customCompare.value = 45;
    assert(customCompare.value === 42);
    assert(!protect(() => { customCompare.value = 99; }).ok && customCompare.value === 42);
    customCompare.value = 51;
    assert(customCompare.value === 51);
    value.value = 7;
    scope.dispose();
    runtime.frameJobs.step();
    assert(invalidations.count === before + 1);

    const owner = runtime.scope();
    const switcher = ref(false);
    const left = ref(1);
    const right = ref(2);
    const branch = owner.computed(() => switcher.value ? right.value : left.value, "branch");
    const recorded: number[] = [];
    assert(owner.watchEffect(() => {
        const result = computedSnapshot(branch);
        if (result.ok) recorded.push(result.value);
    }).ok);
    right.value = 3;
    runtime.frameJobs.step();
    assert(recorded.length === 1);
    switcher.value = true;
    runtime.frameJobs.step();
    assert(recorded[1] === 3);
    left.value = 4;
    runtime.frameJobs.step();
    assert(recorded.length === 2);

    const trigger = ref(true);
    const a: ReadonlyRef<Result<number>> = bindingComputed(owner, () => trigger.value ? b.value : { ok: true, value: 9 }, "A");
    const b: ReadonlyRef<Result<number>> = bindingComputed(owner, () => a.value, "B");
    const failure = a.value;
    assert(!failure.ok && failure.reason.includes("A -> B -> A"));
    trigger.value = false;
    const retry = a.value;
    assert(retry.ok && retry.value === 9);
    owner.dispose();
    assert(!a.value.ok);

    const secret = "NK-opaque";
    MOCK_SECRETS[secret] = true;
    const opaque = nativeRef(secret);
    opaque.value = secret;
    assert(opaque.value === secret);
    assert(store.field("value") === field);
    const accessor = new Accessor(42);
    const view: Ref<number> = accessor;
    assert(view.value === 42 && accessor.reads === 1);
    const layout = readLayoutValue(view);
    assert(layout.ok && layout.value === 42 && accessor.reads === 3);
    return true;
}

export function emptyLoop(count: number) { let total = 0; for (let i = 0; i < count; i++) total += 42; return total; }
export function tableRead(count: number) { let total = 0; for (let i = 0; i < count; i++) total += table.value; return total; }
export function classRead(count: number) { let total = 0; for (let i = 0; i < count; i++) total += plain.value; return total; }
export function accessorRead(count: number) { let total = 0; for (let i = 0; i < count; i++) total += custom.value; return total; }
export function refRead(count: number) { let total = 0; for (let i = 0; i < count; i++) total += signal.value; return total; }
export function trackedRead(count: number) {
    let total = 0;
    const scope = runtime.scope();
    scope.watchEffect(() => { for (let i = 0; i < count; i++) total += signal.value; });
    scope.dispose();
    return total;
}
export function tableWrite(count: number) { for (let i = 0; i < count; i++) table.value = 42; return table.value; }
export function classWrite(count: number) { for (let i = 0; i < count; i++) plain.value = 42; return plain.value; }
export function accessorWrite(count: number) { for (let i = 0; i < count; i++) custom.value = 42; return custom.value; }
export function refSameWrite(count: number) { for (let i = 0; i < count; i++) write.value = 42; return write.value; }
export function refChangedWrite(count: number) { for (let i = 0; i < count; i++) write.value = i; return write.value; }
export function refForcedWrite(count: number) { for (let i = 0; i < count; i++) every.value = 42; return every.value; }
export function refCustomWrite(count: number) { for (let i = 0; i < count; i++) compared.value = 42; return compared.value; }
export function refCreation(count: number) { let total = 0; for (let i = 0; i < count; i++) total += ref(42).value; return total; }
export function fieldRead(count: number) { let total = 0; for (let i = 0; i < count; i++) total += store.field("value").value; return total; }
export function cachedFieldRead(count: number) { let total = 0; for (let i = 0; i < count; i++) total += field.value; return total; }
export function computedRead(count: number) {
    const scope = runtime.scope();
    const computed = scope.computed(() => signal.value);
    let total = 0;
    for (let i = 0; i < count; i++) {
        const value = computedSnapshot(computed);
        if (value.ok) total += value.value;
    }
    scope.dispose();
    return total;
}
export function layoutRef(count: number) {
    let total = 0;
    for (let i = 0; i < count; i++) {
        const next = readLayoutValue(signal);
        if (next.ok) total += next.value ?? 0;
    }
    return total;
}
export function layoutScalar(count: number) {
    let total = 0;
    for (let i = 0; i < count; i++) {
        const next = readLayoutValue(42);
        if (next.ok) total += next.value ?? 0;
    }
    return total;
}
export function layoutInsets(count: number) {
    let total = 0;
    for (let i = 0; i < count; i++) {
        const next = readLayoutValue(insets);
        if (next.ok) total += next.value?.[0] ?? 0;
    }
    return total;
}
