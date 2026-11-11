import { ref, type ReadonlyRef } from "./reactivity";
import { direct, fail, ok, type Failure, type Protect, type Result } from "./result";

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

export function createForm<State extends object>(defaults: State, validate?: FormValidator<State>, protect: Protect = direct) {
    const initial = { ...defaults };
    const issues = ref<readonly FormIssue[]>([]);
    const attempted = ref(false);
    const fields = new Map<Key<State>, FieldState<State[Key<State>]>>();

    type FieldState<Value> = {
        field: FormField<Value>;
        setError: (this: void, message?: string) => void;
        reset: (this: void) => void;
    };

    function values(): State {
        const result = { ...initial };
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
        const value = ref<State[Key<State>]>(initial[key]);
        const error = ref(errorsFor(key, issues.value));
        const touched = ref(false);
        const dirty = ref(false);
        const binding: FormField<State[Key<State>]> = {
            value, error, touched, dirty,
            set: next => {
                value.value = next;
                dirty.value = next !== initial[key];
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
            reset: () => {
                value.value = initial[key];
                error.value = undefined;
                touched.value = false;
                dirty.value = false;
            },
        });
        return binding as FormField<State[K]>;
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
        for (const state of fields.values()) state.reset();
    }

    return { field, values, check, submit, reset, issues: issues as ReadonlyRef<readonly FormIssue[]> };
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
