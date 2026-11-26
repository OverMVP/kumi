import { direct, fail, formatFailure, ok, type Result } from "../src/result";
import { currentScope, withReactiveScope } from "../src/reactive-scope";
import { setupRefKind, type ComputedRef, type ReadonlyRef, type Ref, type SignalRef } from "../src/reactivity";
import type { RuntimeScope } from "../src/runtime";
import { ownedMap, ownedWeakMap, type OwnedMap, type OwnedWeakMap } from "../src/owned-collections";
import { deferStoreWatches, hydrateSetupStore, type StorePersistence } from "./setup-store-persistence";
import { createSetupStoreView, type StoreAccessor } from "./setup-store-view";
import type { StoreStorage } from "./store";

declare const setupStoreShape: unique symbol;

type StoreField<Value> = Value extends SignalRef<infer State> ? State
    : Value extends ComputedRef<infer State> ? State : Value;
type WritableStoreKeys<Source> = {
    [Key in keyof Source]-?: Source[Key] extends SignalRef<unknown> ? Key : never
}[keyof Source];

export type SetupStore<Source extends object> = {
    -readonly [Key in WritableStoreKeys<Source>]: StoreField<Source[Key]>
} & {
    readonly [Key in Exclude<keyof Source, WritableStoreKeys<Source>>]: StoreField<Source[Key]>
} & { readonly [setupStoreShape]: Source };

export type SetupStoreRefs<Source extends object> = {
    [Key in keyof Source as Source[Key] extends SignalRef<unknown> | ComputedRef<unknown> ? Key : never]:
    Source[Key] extends ComputedRef<infer State> ? ReadonlyRef<State> : Source[Key]
};

type PersistedStoreKey<Source> = WritableStoreKeys<Source> & string;

export interface SetupStoreOptions<Source extends object, Key extends PersistedStoreKey<Source>> {
    readonly persist?: {
        readonly pick: readonly Key[];
        readonly storage: StoreStorage<{ [Field in NoInfer<Key>]: StoreField<Source[Field]> }>;
    };
}

interface StoreSlot {
    readonly definition: object;
    store?: object;
}

let owners: OwnedWeakMap<RuntimeScope, OwnedMap<string, StoreSlot>> | undefined;
let bindings: OwnedWeakMap<object, object> | undefined;
const opening: string[] = [];
let activeOwner: RuntimeScope | undefined;

class StoreComputed<T> implements ReadonlyRef<T> {
    constructor(private readonly source: ComputedRef<T>, private readonly name: string) {}

    get value(): T {
        const value = this.source.value;
        if (!value.ok) throw new Error(this.name + ": " + formatFailure(value));
        return value.value;
    }
}

function createStoreFields(id: string, source: Record<string, unknown>) {
    const fields: Record<string, unknown> = {};
    const accessors: Record<string, StoreAccessor> = {};
    const refs: Record<string, ReadonlyRef<unknown>> = {};
    for (const key of Object.keys(source)) {
        const value = source[key];
        const kind = setupRefKind(value);
        if (kind === "signal") {
            const cell = value as Ref<unknown>;
            refs[key] = cell;
            accessors[key] = { get: () => cell.value, set: next => { cell.value = next; }, enumerable: true };
        } else if (kind === "computed") {
            const cell = new StoreComputed(value as ComputedRef<unknown>, id + "." + key);
            refs[key] = cell;
            accessors[key] = { get: () => cell.value, enumerable: true };
        } else {
            fields[key] = value;
        }
    }
    return { store: createSetupStoreView(fields, accessors), refs };
}

function protectLocalSetup<T>(this: void, run: (this: void) => T): Result<T> {
    try {
        return ok(run());
    } catch (problem) {
        return fail(String(problem));
    }
}

/** Define a lazy store which is shared by ID within its owning runtime scope. */
export function defineStore<Source extends object, Key extends PersistedStoreKey<Source> = PersistedStoreKey<Source>>(
    id: string, setup: (this: void) => Source, options?: SetupStoreOptions<NoInfer<Source>, Key>,
): (this: void, owner?: RuntimeScope) => SetupStore<Source> {
    const definition = {};
    const persistence = options?.persist as unknown as StorePersistence | undefined;
    return (owner = activeOwner ?? currentScope()) => {
        if (owner === undefined || !owner.isActive()) throw new Error("Store " + id + " needs an active owner");
        const registry = owners ??= ownedWeakMap<RuntimeScope, OwnedMap<string, StoreSlot>>();
        let group = registry.get(owner);
        if (group === undefined) {
            group = ownedMap<string, StoreSlot>();
            registry.set(owner, group);
        }
        const slots = group;
        const existing = slots.get(id);
        if (existing !== undefined) {
            if (existing.definition !== definition) throw new Error("Duplicate store ID: " + id);
            if (existing.store === undefined) throw new Error("Circular store dependency: " + [...opening, id].join(" -> "));
            return existing.store as SetupStore<Source>;
        }

        const scope = owner.fork();
        if (scope.protect === direct) scope.protect = protectLocalSetup;
        const slot: StoreSlot = { definition };
        slots.set(id, slot);
        opening.push(id);
        const previousOwner = activeOwner;
        activeOwner = owner;
        let opened = false;
        try {
            const ready = withReactiveScope(scope, () => {
                if (persistence === undefined || persistence.pick.length === 0) {
                    return createStoreFields(id, setup() as Record<string, unknown>);
                }
                const startWatches = deferStoreWatches(scope);
                const source = setup() as Record<string, unknown>;
                hydrateSetupStore(id, scope, persistence, source);
                const fields = createStoreFields(id, source);
                startWatches();
                return fields;
            });
            if (!ready.ok) throw new Error("Store " + id + ": " + formatFailure(ready));
            const { store, refs } = ready.value;
            const registered = scope.onDispose(() => {
                bindings?.delete(store);
                slots.delete(id);
            });
            if (!registered.ok) throw new Error("Store " + id + ": " + formatFailure(registered));
            const referenceMap = bindings ??= ownedWeakMap<object, object>();
            referenceMap.set(store, refs);
            slot.store = store;
            opened = true;
            return store as SetupStore<Source>;
        } finally {
            activeOwner = previousOwner;
            opening.pop();
            if (!opened) {
                slots.delete(id);
                scope.dispose();
            }
        }
    };
}

/** Return the store's original writable refs and cached readonly computed views. */
export function storeToRefs<Source extends object>(store: SetupStore<Source>): SetupStoreRefs<Source> {
    const refs = bindings?.get(store);
    if (refs === undefined) throw new Error("Expected an active Kumi setup store");
    return refs as SetupStoreRefs<Source>;
}
