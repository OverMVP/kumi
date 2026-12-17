import type { ReadonlyRef, Result } from "@kumi/core";

type Key<State> = keyof State & string;

export interface FormValuesSource<State extends object> {
    get<K extends Key<State>>(this: void, key: K): State[K] | undefined;
    set<K extends Key<State>>(this: void, key: K, value: NoInfer<State[K]>): void;
}

export type FormValueFields<State extends object> = {
    [K in Key<State>]: {
        get(this: void): State[K] | undefined;
        set(this: void, value: State[K]): void;
    };
};

export type FormValueStore<State extends object> = {
    field<K extends Key<State>>(this: void, key: K): ReadonlyRef<State[K]>;
    patch(this: void, values: Partial<State>): Result<void>;
};
export type FormValueCommit<State extends object> = (this: void, patch: Partial<State>) => Result<void>;
export type FormValidationMode = "onChange" | "onBlur" | "onSubmit";

export type FormValueOptions<State extends object> =
    | { values?: FormValuesSource<State> | FormValueStore<State>; fields?: never; commit?: never }
    | { values: Readonly<State>; commit: FormValueCommit<State>; fields?: never }
    | { fields: FormValueFields<State>; values?: never; commit?: never };

export class LinkedField<Value> implements ReadonlyRef<Value> {
    constructor(private readonly cached: ReadonlyRef<Value>, private readonly read: (this: void) => Value) {}

    get value(): Value {
        const last = this.cached.value;
        const live = this.read();
        return live === last ? last : live;
    }
}

/** Read committed values separately from the controller's local drafts. */
export function formValues<State extends object>(initial: State,
    { values: source, fields: bindings, commit }: FormValueOptions<State>) {
    const store = commit === undefined && source && "patch" in source ? source : undefined;
    const adapter = commit === undefined && source && "get" in source ? source : undefined;
    const save = commit ?? store?.patch;
    const linked = source !== undefined || bindings !== undefined;

    function read<K extends Key<State>>(key: K): State[K] | undefined {
        if (commit !== undefined) return source[key];
        if (store) return store.field(key).value;
        return bindings ? bindings[key].get() : adapter?.get(key);
    }

    function readCurrent<K extends Key<State>>(key: K): State[K] {
        const value = read(key);
        if (value != null) return value;
        return initial[key];
    }

    function writeLinked<K extends Key<State>>(key: K, value: State[K]) {
        if (bindings) bindings[key].set(value);
        else adapter?.set(key, value);
    }

    return { linked, readCurrent, writeLinked, save };
}

export type { Key };
