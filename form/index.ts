import { Fragment, direct, fail, ok, ref, type Failure, type Protect, type ReadonlyRef, type Result, type UIElement, type UINode } from "@kumi/core";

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

export type FormValueOptions<State extends object> =
    | { values?: FormValuesSource<State>; fields?: never }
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
} & ({ validator?: FormSchema; validate?: never } | { validate: FormValidator<NoInfer<State>>; validator?: never })
    & FormValueOptions<NoInfer<State>>;

export function createForm<State extends object>(defaults: State, validate?: FormValidator<State>, protect: Protect = direct) {
    return validate ? useForm({ defaultValues: defaults, validate, protect }) : useForm({ defaultValues: defaults, protect });
}

export function useForm<State extends object>({ defaultValues, validator, validate, protect = direct, values: source, fields: bindings }: FormOptions<State>) {
    const initial = { ...defaultValues };
    const issues = ref<readonly FormIssue[]>([]);
    const attempted = ref(false);
    const fields = new Map<Key<State>, FieldState<State[Key<State>]>>();

    type FieldState<Value> = {
        field: FormField<Value>;
        setError: (this: void, message?: string) => void;
        sync: (this: void) => void;
        reset: (this: void) => void;
    };

    const linked = source !== undefined || bindings !== undefined;

    function read<K extends Key<State>>(key: K): State[K] | undefined {
        return bindings ? bindings[key].get() : source?.get(key);
    }

    function writeLinked<K extends Key<State>>(key: K, value: State[K]) {
        if (bindings) bindings[key].set(value);
        else source?.set(key, value);
    }

    function values(): State {
        const result = { ...initial };
        if (linked) for (const key of Object.keys(initial) as Key<State>[]) {
            const value = read(key);
            if (value !== undefined) result[key] = value;
        }
        for (const [key, state] of fields) result[key] = state.field.value.value;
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

    function check(snapshot = values()) {
        const result = protect(() => validateSnapshot?.(snapshot) ?? []);
        const next = result.ok ? result.value : [{ path: [], message: result.reason }];
        issues.value = next;
        for (const [key, state] of fields) state.setError(errorsFor(key, next));
        return next.length === 0;
    }

    function field<K extends Key<State>>(key: K): FormField<State[K]> {
        const existing = fields.get(key);
        if (existing) return existing.field as FormField<State[K]>;
        const current = () => read(key) ?? initial[key];
        const cached = ref<State[K]>(current());
        const value = linked ? new LinkedField(cached, current) : cached;

        function write(next: State[K]) {
            writeLinked(key, next);
            cached.value = linked ? current() : next;
        }
        const error = ref(errorsFor(key, issues.value));
        const touched = ref(false);
        const dirty = ref(false);
        const binding: FormField<State[K]> = {
            value, error, touched, dirty,
            set: next => {
                write(next);
                dirty.value = value.value !== initial[key];
                if (touched.value || attempted.value) check();
            },
            blur: () => {
                touched.value = true;
                check();
            },
        };
        fields.set(key, {
            field: binding,
            setError: message => { error.value = message; },
            sync: () => { cached.value = current(); },
            reset: () => {
                write(initial[key]);
                error.value = undefined;
                touched.value = false;
                dirty.value = false;
            },
        });
        return binding;
    }

    function register<K extends Key<State>>(name: K): FormBinding<State[K], K> {
        const { value, set, blur } = field(name);
        return { name, defaultValue: initial[name], value, onChange: set, onBlur: blur };
    }

    function submit(save: (this: void, values: State) => void | Failure): Result<State> {
        attempted.value = true;
        const snapshot = values();
        if (!check(snapshot)) return fail(issues.value[0]?.message ?? "The form has validation errors");
        const result = protect(() => save(snapshot));
        if (!result.ok) return result;
        return result.value ?? ok(snapshot);
    }

    function reset() {
        attempted.value = false;
        issues.value = [];
        for (const key of Object.keys(initial) as Key<State>[]) {
            const state = fields.get(key);
            if (state) state.reset();
            else writeLinked(key, initial[key]);
        }
    }

    function sync(key?: Key<State>) {
        if (!linked) return;
        if (key !== undefined) fields.get(key)?.sync();
        else for (const state of fields.values()) state.sync();
    }

    return { field, register, bind: register, values, formState, check, submit, reset, sync, issues: issues as ReadonlyRef<readonly FormIssue[]> };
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
