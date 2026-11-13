import { Fragment, direct, fail, ok, ref, type Failure, type Protect, type ReadonlyRef, type Result, type UIElement, type UINode } from "@kumi/core";

export interface FormIssue {
    path: readonly PropertyKey[];
    message: string;
}

export type FormValidator<State> = (this: void, values: Readonly<State>) => readonly FormIssue[];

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

export interface FormBinding<Value> {
    readonly name: string;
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

export interface FormOptions<State extends object> {
    defaultValues: State;
    validate?: FormValidator<NoInfer<State>>;
    protect?: Protect;
    values?: FormValuesSource<NoInfer<State>>;
}

export function createForm<State extends object>(defaults: State, validate?: FormValidator<State>, protect: Protect = direct) {
    return useForm({ defaultValues: defaults, validate, protect });
}

export function useForm<State extends object>({ defaultValues, validate, protect = direct, values: source }: FormOptions<State>) {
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

    function values(): State {
        const result = { ...initial };
        if (source) for (const key of Object.keys(initial) as Key<State>[]) {
            const value = source.get(key);
            if (value !== undefined) result[key] = value;
        }
        for (const [key, state] of fields) result[key] = state.field.value.value;
        return result;
    }

    function errorsFor(key: Key<State>, all: readonly FormIssue[]) {
        return all.find(issue => issue.path[0] === key)?.message;
    }

    function check(snapshot = values()) {
        const result = protect(() => validate?.(snapshot) ?? []);
        const next = result.ok ? result.value : [{ path: [], message: result.reason }];
        issues.value = next;
        for (const [key, state] of fields) state.setError(errorsFor(key, next));
        return next.length === 0;
    }

    function field<K extends Key<State>>(key: K): FormField<State[K]> {
        const existing = fields.get(key);
        if (existing) return existing.field as FormField<State[K]>;
        const current = () => source?.get(key) ?? initial[key];
        const cached = ref<State[K]>(current());
        const value = source === undefined ? cached : new LinkedField(cached, current);

        function write(next: State[K]) {
            source?.set(key, next);
            cached.value = source === undefined ? next : current();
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

    function bind<K extends Key<State>>(name: K): FormBinding<State[K]> {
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
            else source?.set(key, initial[key]);
        }
    }

    function sync(key?: Key<State>) {
        if (source === undefined) return;
        if (key !== undefined) fields.get(key)?.sync();
        else for (const state of fields.values()) state.sync();
    }

    return { field, bind, values, check, submit, reset, sync, issues: issues as ReadonlyRef<readonly FormIssue[]> };
}

/** Adapt a synchronous safeParse schema. The submit callback receives the form's input values. */
export function fromSchema<State extends object>(schema: {
    safeParse(value: unknown): { success: true } | { success: false; error: { issues: readonly FormIssue[] } };
}): FormValidator<State> {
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
