import { ownedArray, type OwnedRecord } from "../src/owned-collections";
import type { ReadonlyRef } from "../src/reactivity";
import { fail, ok, type Result } from "../src/result";
import { createStore } from "./store-bindings";

export { createStore };

// A store owns the snapshot. A host may supply synchronous storage for it.
export interface StoreStorage<State extends object> {
    read(this: void): Result<Partial<State> | undefined>;
    write(this: void, snapshot: Readonly<State>): Result<void>;
    /** Optional atomic patch. Called for concrete changes after the initial snapshot is complete. */
    writeFields?(this: void, changes: Partial<State>): Result<void>;
    /** Reserve the storage for one open store. Return the release callback, or fail when another store holds it. */
    claim?(this: void, owner: string): Result<(this: void) => void>;
}

type StateKey<State> = keyof State & string;

export interface StateStore<State extends object> {
    field<K extends StateKey<State>>(this: void, key: K): ReadonlyRef<State[K]>;
    set<K extends StateKey<State>>(this: void, key: K, value: NoInfer<State[K]>): Result<void>;
    patch(this: void, values: Partial<State>): Result<void>;
    reset(this: void): Result<void>;
    snapshot(this: void): Readonly<State>;
}

export function createStateStore<State extends object>(defaults: State, storage?: StoreStorage<NoInfer<State>>): Result<StateStore<State>> {
    const restored = storage?.read();
    if (restored && !restored.ok) return restored;
    const initial = {} as State;
    for (const key of Object.keys(defaults) as StateKey<State>[]) {
        const value = defaults[key];
        if (value != null) initial[key] = value;
    }
    const keys = Object.keys(initial) as StateKey<State>[];
    const writable = new Set<StateKey<State>>();
    for (const key of keys) writable.add(key);
    let current = { ...initial };
    let complete = true;
    const { field, sync } = createStore<State>(key => current[key as StateKey<State>] as State[typeof key]);

    function snapshot(): State {
        return { ...(current as OwnedRecord<State>) };
    }

    function apply(next: State): Result<void> {
        const changed = ownedArray<StateKey<State>>();
        for (const key of keys) if (next[key] !== current[key]) changed.push(key);
        if (changed.length === 0) return ok(undefined);
        let written: Result<void> | undefined;
        if (complete && storage?.writeFields !== undefined && changed.length < keys.length) {
            const fields: Partial<State> = {};
            for (const key of changed) fields[key] = next[key];
            written = storage.writeFields(fields);
        } else written = storage?.write(next);
        if (written && !written.ok) return written;
        complete = true;
        current = next;
        for (const key of changed) sync(key);
        return ok(undefined);
    }

    for (const key of keys) {
        const value = restored?.value?.[key];
        if (value !== undefined) current[key] = value;
        else complete = false;
    }

    function patch(values: Partial<State>): Result<void> {
        const next = snapshot();
        for (const key of Object.keys(values) as StateKey<State>[]) {
            const value = values[key];
            if (value == null) continue;
            if (!writable.has(key)) return fail("Unknown state field " + String(key));
            next[key] = value;
        }
        return apply(next);
    }

    function set<K extends StateKey<State>>(key: K, value: NoInfer<State[K]>): Result<void> {
        if (value == null) return fail("Use a concrete value for " + String(key));
        if (!writable.has(key)) return fail("Unknown state field " + String(key));
        return apply({ ...(current as OwnedRecord<State>), [key]: value });
    }

    return ok({
        field,
        set,
        patch,
        reset: () => apply({ ...initial }),
        snapshot,
    });
}
