import { direct, formatFailure, protectLocalSetup, type Result } from "../src/result";
import { withReactiveScope } from "../src/reactive-scope";
import { readStoreComputed, registerRefView, setupRefKind, type ComputedRef, type ResultRef, type ReadonlyRef, type Ref, type SignalRef } from "../src/reactivity";
import type { RuntimeScope } from "../src/runtime";
import type { SchedulingPolicy } from "../src/scheduling";
import type { ServiceToken } from "../src/providers";
import { ownedMap, ownedWeakMap, type OwnedMap, type OwnedReadonlyArray, type OwnedWeakMap } from "../src/owned-collections";
import { batch, deferStoreWatches, hydrateSetupStore } from "./setup-store-persistence";
import { createSetupStoreView, type StoreAccessor } from "./setup-store-view";
import { currentStoreHost, registerStore, type DefaultStorage, type Inject, type StoreHost, type StoreDefinition, type StoreSlot } from "../src/store-host";
import { currentServices } from "../src/service-context";
import type { StoreStorage } from "../src/store-storage";

declare const setupStoreShape: unique symbol;
declare const readonlySource: unique symbol;

/** A read-only view of a store ref. Actions still write the original ref. */
export interface StoreReadonly<T> extends ReadonlyRef<T> {
    readonly [readonlySource]: true;
}

type StoreField<Value> = Value extends SignalRef<infer State> ? State
    : Value extends ComputedRef<infer State> | ResultRef<infer State> ? State
    : Value extends StoreReadonly<infer State> ? State : Value;
type WritableStoreKeys<Source> = {
    [Key in keyof Source]-?: Source[Key] extends SignalRef<unknown> ? Key : never
}[keyof Source];
type ReadonlyStoreKeys<Source> = {
    [Key in keyof Source]-?: Source[Key] extends StoreReadonly<unknown> ? Key : never
}[keyof Source];
type StorePatch<Source> = { [Key in WritableStoreKeys<Source>]?: StoreField<Source[Key]> };

/** Members Kumi adds to every store. */
export interface StoreApi<Source extends object> {
    /** The ID passed to defineStore. */
    readonly $id: string;
    /** Write several writable fields as one change. Persisted fields are saved once. */
    $patch(this: void, values: StorePatch<Source>): Result<void>;
}

export type SetupStore<Source extends object> = {
    -readonly [Key in WritableStoreKeys<Source>]: StoreField<Source[Key]>
} & {
    readonly [Key in Exclude<keyof Source, WritableStoreKeys<Source>>]: StoreField<Source[Key]>
} & StoreApi<Source> & { readonly [setupStoreShape]: Source };

export type SetupStoreRefs<Source extends object> = {
    [Key in keyof Source as Source[Key] extends SignalRef<unknown> | ComputedRef<unknown> | ResultRef<unknown> | StoreReadonly<unknown> ? Key : never]:
    Source[Key] extends ComputedRef<infer State> | ResultRef<infer State> ? ReadonlyRef<State>
        : Source[Key] extends StoreReadonly<infer State> ? ReadonlyRef<State> : Source[Key]
};

type PersistedStoreKey<Source> = (WritableStoreKeys<Source> | ReadonlyStoreKeys<Source>) & string;

export interface SetupStoreOptions<Source extends object, Key extends PersistedStoreKey<Source>> {
    readonly persist?: {
        /** Refs to save. A field exposed through readonly() can be saved too. */
        readonly pick: readonly Key[];
        /** Save in the addon's per-character SavedVariables instead of the account-wide one. */
        readonly perCharacter?: boolean;
        /** Defaults to the addon's SavedVariables, under this store's ID. */
        readonly storage?: StoreStorage<{ [Field in NoInfer<Key>]: StoreField<Source[Field]> }>;
    };
}

/** The function defineStore returns. Call it to get the store. */
export type StoreFactory<Source extends object> = (this: void, owner?: RuntimeScope) => SetupStore<Source>;
/** Any function returned by defineStore, as listed in a module's `stores`. */
class ReadonlyView<T> implements ReadonlyRef<T> {
    constructor(readonly source: Ref<T>) {}

    get value(): T {
        return this.source.value;
    }
}

class StoreComputed<T> implements ReadonlyRef<T> {
    constructor(private readonly source: ComputedRef<T> | ResultRef<T>, private readonly name: string) {}

    get value(): T {
        return readStoreComputed(this.source, this.name);
    }
}

let owners: OwnedWeakMap<RuntimeScope, OwnedMap<string, StoreSlot>> | undefined;
let bindings: OwnedWeakMap<object, object> | undefined;
const opening: string[] = [];
let activeInject: Inject | undefined;

/** Expose a ref read-only. Store actions keep writing the ref you pass in. */
export function readonly<T>(this: void, source: Ref<T>): StoreReadonly<T> {
    return registerRefView(new ReadonlyView(source)) as unknown as StoreReadonly<T>;
}

/**
 * Capture a service in a model hook during module UI setup or in a registered store's setup.
 * The owner provides the service locally or imports it from another module.
 */
export function inject<Value extends object>(this: void, token: abstract new (...dependencies: never[]) => Value): Value;
export function inject<Value extends object>(this: void, token: ServiceToken<Value>): Value;
export function inject<Value extends object>(this: void, token: ServiceToken<Value>): Value {
    // An unregistered store opened by a view must not inherit that view's providers.
    const resolve = opening.length > 0 ? activeInject : currentServices();
    if (resolve === undefined) {
        throw new Error("inject(" + token.name + ") works only inside the setup of a store listed in a module's stores or a model hook called during module UI setup");
    }
    const result = resolve(token);
    if (!result.ok) throw new Error(formatFailure(result));
    return result.value as Value;
}

function createStoreFields(id: string, source: Record<string, unknown>) {
    const fields: Record<string, unknown> = {};
    const accessors: Record<string, StoreAccessor> = {};
    const refs: Record<string, ReadonlyRef<unknown>> = {};
    const cells: Record<string, Ref<unknown>> = {};
    for (const key of Object.keys(source)) {
        if (key === "$id" || key === "$patch") throw new Error("Store " + id + " cannot declare " + key);
        const value = source[key];
        const kind = setupRefKind(value);
        if (kind === "signal") {
            const cell = value as Ref<unknown>;
            refs[key] = cell;
            cells[key] = cell;
            accessors[key] = { get: () => cell.value, set: next => { cell.value = next; }, enumerable: true };
        } else if (kind === "computed") {
            const cell = registerRefView(new StoreComputed(value as ComputedRef<unknown>, id + "." + key));
            refs[key] = cell;
            accessors[key] = { get: () => cell.value, enumerable: true };
        } else if (value instanceof ReadonlyView) {
            const view = value as ReadonlyView<unknown>;
            refs[key] = view;
            cells[key] = view.source;
            accessors[key] = { get: () => view.value, enumerable: true };
        } else {
            fields[key] = value;
        }
    }
    fields.$id = id;
    fields.$patch = (values: Record<string, unknown>) => batch(() => {
        for (const key of Object.keys(values)) {
            const accessor = accessors[key];
            const write = accessor?.set;
            if (write === undefined) throw new Error("Store " + id + " cannot patch " + key + ": it is not a writable ref");
            write(values[key]);
        }
    });
    return { store: createSetupStoreView(fields, accessors), refs, cells };
}

function defaultsOf(pick: OwnedReadonlyArray<string>, cells: Readonly<Record<string, Ref<unknown>>>) {
    const defaults: Record<string, unknown> = {};
    for (const key of pick) {
        const cell = cells[key];
        if (cell !== undefined) defaults[key] = cell.value;
    }
    return defaults;
}

/** Open one instance in a registry, or return the instance it already holds. */
function openStore(definition: StoreDefinition, owner: RuntimeScope, registry: OwnedMap<string, StoreSlot>,
    resolve: Inject | undefined, storage: DefaultStorage | undefined, scheduling?: SchedulingPolicy): object {
    const { id, setup, persistence } = definition;
    if (!owner.isActive()) throw new Error("Store " + id + " needs an active owner");
    const existing = registry.get(id);
    if (existing !== undefined) {
        if (existing.definition !== definition) throw new Error("Duplicate store ID: " + id);
        if (existing.store === undefined) throw new Error("Circular store dependency: " + [...opening, id].join(" -> "));
        return existing.store;
    }

    const scope = owner.fork();
    if (scheduling !== undefined) scope.scheduling = scheduling;
    if (scope.protect === direct) scope.protect = protectLocalSetup;
    const slot: StoreSlot = { definition };
    registry.set(id, slot);
    opening.push(id);
    const previousInject = activeInject;
    activeInject = resolve;
    let opened = false;
    try {
        const ready = withReactiveScope(scope, () => {
            if (persistence === undefined || persistence.pick.length === 0) {
                return createStoreFields(id, setup() as Record<string, unknown>);
            }
            const startWatches = deferStoreWatches(scope);
            const fields = createStoreFields(id, setup() as Record<string, unknown>);
            const perCharacter = persistence.perCharacter === true;
            const chosen = persistence.storage ?? storage?.(id, defaultsOf(persistence.pick, fields.cells), perCharacter);
            if (chosen === undefined) {
                throw new Error("Store " + id + " persists fields but has no storage. Set addon."
                    + (perCharacter ? "savedVariablesPerCharacter" : "savedVariables") + " in kumi.config.ts or pass persist.storage.");
            }
            hydrateSetupStore(id, scope, persistence.pick, chosen, fields.cells);
            startWatches();
            return fields;
        });
        if (!ready.ok) throw new Error("Store " + id + ": " + formatFailure(ready));
        const { store, refs } = ready.value;
        const registered = scope.onDispose(() => {
            bindings?.delete(store);
            if (registry.get(id) === slot) registry.delete(id);
        });
        if (!registered.ok) throw new Error("Store " + id + ": " + formatFailure(registered));
        const referenceMap = bindings ??= ownedWeakMap<object, object>();
        referenceMap.set(store, refs);
        slot.store = store;
        opened = true;
        return store;
    } finally {
        activeInject = previousInject;
        opening.pop();
        if (!opened) {
            if (registry.get(id) === slot) registry.delete(id);
            scope.dispose();
        }
    }
}

function openOwned(definition: StoreDefinition, owner: RuntimeScope) {
    const registry = owners ??= ownedWeakMap<RuntimeScope, OwnedMap<string, StoreSlot>>();
    let group = registry.get(owner);
    if (group === undefined) {
        group = ownedMap<string, StoreSlot>();
        registry.set(owner, group);
    }
    return openStore(definition, owner, group, undefined, currentStoreHost()?.storage);
}

function openHosted(host: StoreHost, definition: StoreDefinition) {
    const registration = host.registrations.get(definition);
    const owner = registration?.owner ?? host.root();
    if (owner === undefined) throw new Error("Store " + definition.id + " needs a running addon");
    return openStore(definition, owner, host.instances, registration?.resolve, host.storage, registration?.scheduling);
}

/**
 * Define a store. Call the returned function anywhere in the addon to get its single instance.
 * List it in a module's `stores` when its setup uses inject().
 */
export function defineStore<Source extends object, Key extends PersistedStoreKey<Source> = PersistedStoreKey<Source>>(
    id: string, setup: (this: void) => Source, options?: SetupStoreOptions<NoInfer<Source>, Key>,
): StoreFactory<Source> {
    const persist = options?.persist;
    const definition: StoreDefinition = {
        id,
        setup: setup as (this: void) => object,
        persistence: persist === undefined ? undefined : {
            pick: persist.pick as unknown as OwnedReadonlyArray<string>,
            perCharacter: persist.perCharacter,
            storage: persist.storage as unknown as StoreStorage<Record<string, unknown>> | undefined,
        },
    };
    const useStore = (owner?: RuntimeScope) => {
        if (owner !== undefined) return openOwned(definition, owner) as SetupStore<Source>;
        const host = currentStoreHost();
        if (host === undefined) throw new Error("Store " + id + " needs a running addon. Call it after startAddon, or pass an owner scope.");
        return openHosted(host, definition) as SetupStore<Source>;
    };
    registerStore(useStore, definition);
    return useStore;
}

/** Return the store's refs for JSX bindings: writable refs stay writable, computed and readonly fields are read-only. */
export function storeToRefs<Source extends object>(store: SetupStore<Source>): SetupStoreRefs<Source> {
    const refs = bindings?.get(store);
    if (refs === undefined) throw new Error("Expected an active Kumi setup store");
    return refs as SetupStoreRefs<Source>;
}
