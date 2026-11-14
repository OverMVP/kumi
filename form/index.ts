import { Fragment, direct, fail, ok, ref, type Failure, type Protect, type ReadonlyRef, type Result, type UIElement, type UINode } from "@kumi/core";
import type { StateStore } from "@kumi/state";

export interface FormIssue {
    path: readonly PropertyKey[];
    message: string;
    code?: string;
}

export type FormValidator<State> = (this: void, values: Readonly<State>) => readonly FormIssue[];
export interface FormSchema {
    safeParse(value: unknown): { success: true } | { success: false; error: { issues: readonly FormIssue[] } };
}

export interface FormField<Value> {
    readonly value: ReadonlyRef<Value>;
    readonly error: ReadonlyRef<string | undefined>;
    readonly touched: ReadonlyRef<boolean>;
    readonly dirty: ReadonlyRef<boolean>;
    set(this: void, value: Value): void;
    blur(this: void): void;
}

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

export type FormValueStore<State extends object> = Pick<StateStore<State>, "field" | "patch">;
export type FormValidationMode = "onChange" | "onBlur" | "onSubmit";

export type FormValueOptions<State extends object> =
    | { values?: FormValuesSource<State> | FormValueStore<State>; fields?: never }
    | { fields: FormValueFields<State>; values?: never };

export interface FormBinding<Value, Name extends string = string> {
    readonly name: Name;
    readonly defaultValue: Value;
    readonly value: ReadonlyRef<Value>;
    onChange(this: void, value: Value): void;
    onBlur(this: void): void;
}

class LinkedField<Value> implements ReadonlyRef<Value> {
    constructor(private readonly cached: ReadonlyRef<Value>, private readonly read: (this: void) => Value) {}

    get value(): Value {
        const last = this.cached.value;
        const live = this.read();
        return live === last ? last : live;
    }
}

export type FormOptions<State extends object> = {
    defaultValues: State;
    protect?: Protect;
    mode?: FormValidationMode;
} & ({ validator?: FormSchema; validate?: never } | { validate: FormValidator<NoInfer<State>>; validator?: never })
    & FormValueOptions<NoInfer<State>>;

export function createForm<State extends object>(defaults: State, validate?: FormValidator<State>, protect: Protect = direct) {
    return validate ? useForm({ defaultValues: defaults, validate, protect }) : useForm({ defaultValues: defaults, protect });
}

export function useForm<State extends object>({ defaultValues, validator, validate, protect = direct, mode = "onBlur",
    values: source, fields: bindings }: FormOptions<State>) {
    const initial = { ...defaultValues };
    const issues = ref<readonly FormIssue[]>([]);
    let attempted = false;
    const fields = new Map<Key<State>, FieldState<State[Key<State>]>>();

    type FieldState<Value> = {
        field: FormField<Value>;
        setError: (this: void, message?: string) => void;
        touch: (this: void) => void;
        edit: (this: void, value: Value | undefined) => void;
        clear: (this: void) => void;
        sync: (this: void) => void;
        reset: (this: void) => void;
    };

    const keys = Object.keys(initial) as Key<State>[];
    const store = source && "patch" in source ? source : undefined;
    const adapter = source && "get" in source ? source : undefined;
    const linked = source !== undefined || bindings !== undefined;

    function read<K extends Key<State>>(key: K): State[K] | undefined {
        if (store) return store.field(key).value;
        return bindings ? bindings[key].get() : adapter?.get(key);
    }

    function writeLinked<K extends Key<State>>(key: K, value: State[K]) {
        if (bindings) bindings[key].set(value);
        else adapter?.set(key, value);
    }

    function values(): State {
        const result = { ...initial };
        for (const key of keys) result[key] = readValue(key);
        return result;
    }

    function readValue<K extends Key<State>>(key: K): State[K] {
        const registered = fields.get(key);
        if (registered) return registered.field.value.value as State[K];
        return read(key) ?? initial[key];
    }

    function getValues(): State;
    function getValues<K extends Key<State>>(key: K): State[K];
    function getValues<K extends Key<State>>(keys: readonly K[]): Pick<State, K>;
    function getValues<K extends Key<State>>(selection?: K | readonly K[]) {
        if (selection === undefined) return values();
        if (typeof selection === "string") return readValue(selection);
        const selected = {} as Pick<State, K>;
        for (const key of selection) selected[key] = readValue(key);
        return selected;
    }

    function getFieldErrors(key: Key<State>): readonly FormIssue[] {
        return issues.value.filter(issue => issue.path[0] === key);
    }

    function getFormErrors(): readonly FormIssue[] {
        return issues.value.filter(issue => issue.path.length === 0);
    }

    function getFieldState(key: Key<State>) {
        const registered = fields.get(key)?.field;
        return {
            dirty: registered?.dirty.value ?? false,
            touched: registered?.touched.value ?? false,
            errors: getFieldErrors(key),
        };
    }

    const formState = { getValues, getFieldErrors, getFormErrors, getFieldState };

    function errorsFor(key: Key<State>, all: readonly FormIssue[]) {
        return all.find(issue => issue.path[0] === key)?.message;
    }

    const validateSnapshot = validator ? fromSchema<State>(validator) : validate;

    function validateValues(snapshot: State): readonly FormIssue[] {
        const result = protect(() => validateSnapshot?.(snapshot) ?? []);
        return result.ok ? result.value : [{ path: [], message: result.reason }];
    }

    function reportIssues(next: readonly FormIssue[]) {
        issues.value = next;
        for (const [key, state] of fields) state.setError(errorsFor(key, next));
    }

    function check(snapshot = values()) {
        const next = validateValues(snapshot);
        reportIssues(next);
        return next.length === 0;
    }

    function applyStore(patch: Partial<State>, changed: readonly Key<State>[]) {
        if (!store) return fail("The form has no reactive store");
        if (validateSnapshot) {
            // Validate the proposed saved values. An unrelated invalid draft stays local.
            const candidate = { ...initial };
            for (const key of keys) candidate[key] = patch[key] ?? read(key) ?? initial[key];
            const errors = validateValues(candidate);
            if (errors.length > 0) {
                for (const key of changed) {
                    field(key);
                    fields.get(key)?.edit(patch[key]);
                }
                if (attempted || mode === "onChange" || mode === "onBlur"
                    && changed.some(key => fields.get(key)?.field.touched.value === true)) check();
                return fail(errors[0].message);
            }
        }
        const saved = store.patch(patch);
        if (!saved.ok) {
            for (const key of changed) {
                field(key);
                fields.get(key)?.edit(patch[key]);
            }
            reportIssues([{ path: [], message: saved.reason }]);
            return saved;
        }
        for (const key of changed) fields.get(key)?.edit(undefined);
        if (attempted || mode === "onChange" || issues.value.length > 0) check();
        return saved;
    }

    function field<K extends Key<State>>(key: K): FormField<State[K]> {
        const existing = fields.get(key);
        if (existing) return existing.field as FormField<State[K]>;
        const current = () => read(key) ?? initial[key];
        const cached = ref<State[K]>(current());
        const draft = store ? ref<State[K] | undefined>(undefined) : undefined;
        const value = linked ? new LinkedField(cached, () => draft?.value ?? current()) : cached;

        function write(next: State[K]) {
            writeLinked(key, next);
            cached.value = linked ? current() : next;
        }
        const error = ref(errorsFor(key, issues.value));
        const touched = ref(false);
        const dirty = ref(false);
        const binding: FormField<State[K]> = {
            value, error, touched, dirty,
            set: next => { setValue(key, next); },
            blur: () => {
                touched.value = true;
                if (mode !== "onSubmit" || attempted) check();
            },
        };
        const state: FieldState<State[K]> = {
            field: binding,
            touch: () => { touched.value = true; },
            setError: message => { error.value = message; },
            edit: next => {
                if (draft) draft.value = next;
                else if (next !== undefined) write(next);
                dirty.value = value.value !== initial[key];
            },
            clear: () => {
                if (draft) draft.value = undefined;
                error.value = undefined;
                touched.value = false;
                dirty.value = false;
            },
            sync: () => { cached.value = current(); },
            reset: () => {
                write(initial[key]);
                error.value = undefined;
                touched.value = false;
                dirty.value = false;
            },
        };
        // The map erases the correlation between its key and the field's value type.
        fields.set(key, state as unknown as FieldState<State[Key<State>]>);
        return binding;
    }

    function register<K extends Key<State>>(name: K): FormBinding<State[K], K> {
        const { value, set, blur } = field(name);
        return { name, defaultValue: initial[name], value, onChange: set, onBlur: blur };
    }

    function setValues(patch: Partial<State>): Result<void> {
        const changed = keys.filter(key => patch[key] !== undefined);
        if (changed.length === 0) return ok(undefined);
        if (store) return applyStore(patch, changed);
        if (linked && changed.length > 1) return fail("Atomic edits require a reactive form store");
        for (const key of changed) {
            field(key);
            fields.get(key)?.edit(patch[key]);
        }
        if (attempted || mode === "onChange" || mode === "onBlur"
            && changed.some(key => fields.get(key)?.field.touched.value === true)) check();
        return ok(undefined);
    }

    function setValue<K extends Key<State>>(key: K, value: NoInfer<State[K]>, options?: { shouldTouch?: boolean }): Result<void> {
        if (options?.shouldTouch) {
            field(key);
            fields.get(key)?.touch();
        }
        const patch: Partial<State> = {};
        patch[key] = value;
        return setValues(patch);
    }

    function submit(save: (this: void, values: State) => void | Failure): Result<State> {
        attempted = true;
        const snapshot = values();
        if (!check(snapshot)) return fail(issues.value[0]?.message ?? "The form has validation errors");
        const result = protect(() => save(snapshot));
        if (!result.ok) return result;
        return result.value ?? ok(snapshot);
    }

    function handleSubmit(save: Parameters<typeof submit>[0]) {
        return () => submit(save);
    }

    function resetField<K extends Key<State>>(key: K): Result<void> {
        const result = setValue(key, initial[key]);
        if (!result.ok) return result;
        fields.get(key)?.clear();
        reportIssues(issues.value.filter(issue => issue.path[0] !== key));
        return result;
    }

    function revertField<K extends Key<State>>(key: K): Result<void> {
        if (!linked) return resetField(key);
        fields.get(key)?.clear();
        reportIssues(issues.value.filter(issue => issue.path[0] !== key));
        return ok(undefined);
    }

    function reset(): Result<void> {
        if (store) {
            const saved = applyStore(initial, keys);
            if (!saved.ok) return saved;
            for (const state of fields.values()) state.clear();
        } else {
            for (const key of keys) {
                const state = fields.get(key);
                if (state) state.reset();
                else writeLinked(key, initial[key]);
            }
        }
        attempted = false;
        reportIssues([]);
        return ok(undefined);
    }

    function revert(): Result<void> {
        if (!linked) return reset();
        for (const state of fields.values()) state.clear();
        attempted = false;
        reportIssues([]);
        return ok(undefined);
    }

    function sync(key?: Key<State>) {
        if (!linked) return;
        if (key !== undefined) fields.get(key)?.sync();
        else for (const state of fields.values()) state.sync();
    }

    return { field, register, bind: register, values, formState, setValue, setValues, check, submit, handleSubmit, reset, resetField, revert, revertField, sync, issues: issues as ReadonlyRef<readonly FormIssue[]> };
}

/** Adapt a synchronous safeParse schema. The submit callback receives the form's input values. */
export function fromSchema<State extends object>(schema: FormSchema): FormValidator<State> {
    return values => {
        const result = schema.safeParse(values);
        return result.success ? [] : result.error.issues;
    };
}

export function Form<State extends object>(props: {
    form: ReturnType<typeof useForm<State>>;
    children?: UINode | ((this: void, form: ReturnType<typeof useForm<State>>) => UIElement);
}): UIElement {
    return typeof props.children === "function" ? props.children(props.form) : Fragment({ children: props.children });
}
