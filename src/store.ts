import { ref, type ReadonlyRef, type Ref } from "./reactivity";
import { fail, ok, type Result } from "./result";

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
    const keys = Object.keys(defaults) as StateKey<State>[];
    const initial = { ...defaults };
    let current = { ...initial };
    const { field, sync } = createStore<State>(key => current[key]);

    function apply(values: Partial<State>, base: State): Result<void> {
        const next = { ...base };
        const changed: StateKey<State>[] = [];
        for (const key of keys) {
            const value = values[key];
            if (value !== undefined) next[key] = value;
            if (next[key] !== current[key]) changed.push(key);
        }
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

    function set<K extends StateKey<State>>(key: K, value: NoInfer<State[K]>): Result<void> {
        if (value === undefined) return fail("Use a concrete value for " + key);
        return apply({ [key]: value } as Partial<State>, current);
    }

    return ok({
        field,
        set,
        patch: values => apply(values, current),
        reset: () => apply({}, initial),
        snapshot: () => ({ ...current }),
    });
}
