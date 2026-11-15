import { fail, ok, ref, type ReadonlyRef, type Ref, type Result } from "@kumi/core";

export function createStore<State extends object>(read: <K extends keyof State>(this: void, key: K) => State[K]) {
    const fields = new Map<keyof State, Ref<State[keyof State]>>();

    function field<K extends keyof State>(key: K): ReadonlyRef<State[K]> {
        let value = fields.get(key);
        if (!value) {
            value = ref(read(key));
            fields.set(key, value);
        }
        return value as ReadonlyRef<State[K]>;
    }

    function sync(key?: keyof State) {
        if (key !== undefined) {
            const value = fields.get(key);
            if (value) value.value = read(key);
            return;
        }
        for (const [field, value] of fields) value.value = read(field);
    }

    return { field, sync };
}

// A store owns the snapshot. A host may supply synchronous storage for it.
export interface StoreStorage<State extends object> {
    read(this: void): Result<Partial<State> | undefined>;
    write(this: void, snapshot: Readonly<State>): Result<void>;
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
    const initial = Object.fromEntries(Object.entries(defaults).filter(([, value]) => value != null)) as State;
    const keys = Object.keys(initial) as StateKey<State>[];
    const writable = new Set(keys);
    let current = { ...initial };
    const { field, sync } = createStore<State>(key => current[key]);

    function apply(next: State): Result<void> {
        const changed = keys.filter(key => next[key] !== current[key]);
        if (changed.length === 0) return ok(undefined);
        const written = storage?.write(next);
        if (written && !written.ok) return written;
        current = next;
        for (const key of changed) sync(key);
        return ok(undefined);
    }

    for (const key of keys) {
        const value = restored?.value?.[key];
        if (value !== undefined) current[key] = value;
    }

    function patch(values: Partial<State>): Result<void> {
        const next = { ...current };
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
        return apply({ ...current, [key]: value });
    }

    return ok({
        field,
        set,
        patch,
        reset: () => apply({ ...initial }),
        snapshot: () => ({ ...current }),
    });
}
