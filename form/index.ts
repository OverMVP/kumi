import { Fragment, createContext, direct, fail, ok, ref, type FocusRef, type FocusTarget, type Protect, type ReadonlyRef, type Result, type UIElement, type UINode } from "@kumi/core";

export interface FormError {
    readonly message: string;
    readonly code?: string;
}

export interface FormIssue extends FormError {
    readonly path: readonly PropertyKey[];
}

export type FormValidator<State> = (this: void, values: Readonly<State>) => readonly FormIssue[];
export interface FormSchema {
    safeParse(this: object, value: unknown): { success: true } | { success: false; error: { issues: readonly FormIssue[] } };
}

export interface FormField<Value> {
    readonly value: ReadonlyRef<Value>;
    readonly error: ReadonlyRef<string | undefined>;
    readonly errors: ReadonlyRef<readonly FormIssue[]>;
    readonly ref: FocusRef;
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

export interface FormBinding<Value, Name extends string = string> {
    readonly name: Name;
    readonly defaultValue: Value;
    readonly value: ReadonlyRef<Value>;
    readonly ref: FocusRef;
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
    values: source, fields: bindings, commit }: FormOptions<State>) {
    const initial = Object.fromEntries(Object.entries(defaultValues).filter(([, value]) => value != null)) as State;
    const issues = ref<readonly FormIssue[]>([]);
    let validationIssues: readonly FormIssue[] = [];
    const errorsByField = new Map<Key<State>, FormIssue>();
    let formErrors: FormIssue[] = [];
    let storageError: FormIssue | undefined;
    let attempted = false;
    const fields = new Map<Key<State>, FieldState<State[Key<State>]>>();
    const targets = new Map<Key<State>, FocusTarget>();

    type FieldState<Value> = {
        field: FormField<Value>;
        setErrors: (this: void, issues: readonly FormIssue[]) => void;
        touch: (this: void) => void;
        edit: (this: void, value: Value | undefined) => void;
        clear: (this: void) => void;
        sync: (this: void) => void;
        reset: (this: void) => void;
    };

    const keys = Object.keys(initial) as Key<State>[];
    const writable = new Set(keys);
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

    function values(): State {
        const result = { ...initial };
        for (const key of keys) result[key] = readValue(key);
        return result;
    }

    function readValue<K extends Key<State>>(key: K): State[K] {
        const registered = fields.get(key);
        if (registered) return registered.field.value.value as State[K];
        return readCurrent(key);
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

    function sameErrors(left: readonly FormIssue[], right: readonly FormIssue[]) {
        return left.length === right.length && left.every((issue, index) => {
            const next = right[index];
            return issue.message === next.message && issue.code === next.code && issue.path.length === next.path.length
                && issue.path.every((part, offset) => part === next.path[offset]);
        });
    }

    const validateSnapshot = validator ? fromSchema<State>(validator) : validate;

    function validateValues(snapshot: State): readonly FormIssue[] {
        const result = protect(() => validateSnapshot?.(snapshot) ?? []);
        return result.ok ? result.value : [{ path: [], message: result.reason }];
    }

    function publishIssues() {
        const next = [...validationIssues, ...formErrors];
        if (storageError) next.push(storageError);
        for (const error of errorsByField.values()) next.push(error);
        if (sameErrors(issues.value, next)) return;
        issues.value = next;
        for (const [key, state] of fields) state.setErrors(next.filter(issue => issue.path[0] === key));
    }

    function reportIssues(next: readonly FormIssue[]) {
        validationIssues = next;
        publishIssues();
    }

    function setError(key: Key<State>, error: FormError) {
        errorsByField.set(key, { ...error, path: [key] });
        publishIssues();
    }

    function clearErrors(key?: Key<State>) {
        if (key === undefined) {
            errorsByField.clear();
            validationIssues = validationIssues.filter(issue => issue.path.length === 0);
        } else {
            errorsByField.delete(key);
            validationIssues = validationIssues.filter(issue => issue.path[0] !== key);
        }
        publishIssues();
    }

    function setFormError(error: FormError) {
        formErrors = [...formErrors, { ...error, path: [] }];
        publishIssues();
    }

    function clearFormErrors() {
        formErrors = [];
        storageError = undefined;
        validationIssues = validationIssues.filter(issue => issue.path.length !== 0);
        publishIssues();
    }

    function check(snapshot = values()) {
        const next = validateValues(snapshot);
        reportIssues(next);
        return next.length === 0;
    }

    function applyStore(commitValues: FormValueCommit<State>, patch: Partial<State>, changed: readonly Key<State>[]) {
        if (validateSnapshot) {
            // Validate the proposed saved values. An unrelated invalid draft stays local.
            const candidate = { ...initial, ...patch };
            const changedKeys = new Set(changed);
            for (const key of keys) {
                if (!changedKeys.has(key)) candidate[key] = readCurrent(key);
            }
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
        const saved = commitValues(patch);
        if (!saved.ok) {
            for (const key of changed) {
                field(key);
                fields.get(key)?.edit(patch[key]);
            }
            storageError = { path: [], message: saved.reason, code: "store-write" };
            publishIssues();
            return saved;
        }
        storageError = undefined;
        for (const key of changed) {
            fields.get(key)?.edit(undefined);
            errorsByField.delete(key);
        }
        if (attempted || mode === "onChange" || validationIssues.length > 0) check();
        else publishIssues();
        return saved;
    }

    function field<K extends Key<State>>(key: K): FormField<State[K]> {
        const existing = fields.get(key);
        if (existing) return existing.field as FormField<State[K]>;
        const current = () => readCurrent(key);
        const cached = ref<State[K]>(current());
        const draft = save ? ref<State[K] | undefined>(undefined) : undefined;
        const value = linked ? new LinkedField(cached, () => {
            const edited = draft?.value;
            if (edited != null) return edited;
            return current();
        }) : cached;

        function write(next: State[K]) {
            writeLinked(key, next);
            cached.value = linked ? current() : next;
        }
        const errors = ref(getFieldErrors(key));
        const error = ref<string | undefined>(errors.value[0]?.message);
        const touched = ref(false);
        const dirty = ref(false);
        const binding: FormField<State[K]> = {
            value, error, errors, touched, dirty,
            ref: target => {
                if (target === undefined) targets.delete(key);
                else targets.set(key, target);
            },
            set: next => { setValue(key, next); },
            blur: () => {
                touched.value = true;
                if (mode !== "onSubmit" || attempted) check();
            },
        };
        const state: FieldState<State[K]> = {
            field: binding,
            touch: () => { touched.value = true; },
            setErrors: next => {
                if (!sameErrors(errors.value, next)) errors.value = next;
                error.value = next[0]?.message;
            },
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
        const { value, ref, set, blur } = field(name);
        return { name, defaultValue: initial[name], value, ref, onChange: set, onBlur: blur };
    }

    function rejectWrite(key: Key<State>, message: string): Result<void> {
        setError(key, { message, code: "form-write" });
        return fail(message);
    }

    function setValues(patch: Partial<State>): Result<void> {
        const entries = Object.entries(patch).filter(([, value]) => value != null);
        const changed = entries.map(([key]) => key as Key<State>);
        for (const key of changed) {
            if (!writable.has(key)) return rejectWrite(key, "Unknown form field " + String(key));
        }
        if (changed.length === 0) return ok(undefined);
        return applyValues(Object.fromEntries(entries) as Partial<State>, changed);
    }

    function applyValues(patch: Partial<State>, changed: readonly Key<State>[]): Result<void> {
        if (save) return applyStore(save, patch, changed);
        if (linked && changed.length > 1) return fail("Atomic edits require a reactive form store");
        for (const key of changed) {
            field(key);
            fields.get(key)?.edit(patch[key]);
            errorsByField.delete(key);
        }
        if (attempted || mode === "onChange" || mode === "onBlur"
            && changed.some(key => fields.get(key)?.field.touched.value === true)) check();
        else publishIssues();
        return ok(undefined);
    }

    function setValue<K extends Key<State>>(key: K, value: NoInfer<State[K]>, options?: { shouldTouch?: boolean }): Result<void> {
        if (value == null) return rejectWrite(key, "Use a concrete value for " + String(key));
        if (!writable.has(key)) return rejectWrite(key, "Unknown form field " + String(key));
        if (options?.shouldTouch) {
            field(key);
            fields.get(key)?.touch();
        }
        return applyValues({ [key]: value } as Partial<State>, [key]);
    }

    function setFocus(key: Key<State>): Result<void> {
        const target = targets.get(key);
        if (!target) return fail("No focus target for form field " + key);
        const result = protect(target.focus);
        if (!result.ok) return result;
        return result.value ? ok(undefined) : fail("Form field cannot receive focus: " + key);
    }

    function submit(save: (this: void, values: State) => void | Result<void>, options?: { focusFirstError?: boolean }): Result<State> {
        attempted = true;
        const snapshot = values();
        if (!check(snapshot)) {
            if (options?.focusFirstError) {
                for (const key of keys) if (getFieldErrors(key).length > 0 && setFocus(key).ok) break;
            }
            return fail(issues.value[0]?.message ?? "The form has validation errors");
        }
        const result = protect(() => save(snapshot));
        if (!result.ok) return result;
        return result.value && !result.value.ok ? result.value : ok(snapshot);
    }

    function handleSubmit(save: Parameters<typeof submit>[0], options?: Parameters<typeof submit>[1]) {
        return () => submit(save, options);
    }

    function resetField<K extends Key<State>>(key: K): Result<void> {
        const result = setValue(key, initial[key]);
        if (!result.ok) return result;
        fields.get(key)?.clear();
        clearErrors(key);
        return result;
    }

    function revertField<K extends Key<State>>(key: K): Result<void> {
        if (!linked) return resetField(key);
        fields.get(key)?.clear();
        clearErrors(key);
        return ok(undefined);
    }

    function reset(): Result<void> {
        if (save) {
            const saved = applyStore(save, initial, keys);
            if (!saved.ok) return saved;
            for (const state of fields.values()) state.clear();
        } else {
            for (const key of keys) {
                const state = fields.get(key);
                if (state) state.reset();
                else writeLinked(key, initial[key]);
            }
        }
        clearAllIssues();
        return ok(undefined);
    }

    function clearAllIssues() {
        attempted = false;
        errorsByField.clear();
        formErrors = [];
        storageError = undefined;
        reportIssues([]);
    }

    function revert(): Result<void> {
        if (!linked) return reset();
        for (const state of fields.values()) state.clear();
        clearAllIssues();
        return ok(undefined);
    }

    function sync(key?: Key<State>) {
        if (!linked) return;
        if (key !== undefined) fields.get(key)?.sync();
        else for (const state of fields.values()) state.sync();
    }

    return { field, register, bind: register, values, formState, setValue, setValues, check, submit, handleSubmit, reset, resetField, revert, revertField,
        setFocus, setError, clearErrors, setFormError, clearFormErrors, sync, issues: issues as ReadonlyRef<readonly FormIssue[]>, protect };
}

/** Adapt a synchronous safeParse schema. The submit callback receives the form's input values. */
export function fromSchema<State extends object>(schema: FormSchema): FormValidator<State> {
    return values => {
        const result = schema.safeParse(values);
        return result.success ? [] : result.error.issues;
    };
}

export type FormController<State extends object> = ReturnType<typeof useForm<State>>;

const context = createContext<unknown>();
const missingForm = fail("Form fields require a parent Form or an explicit control");

type FormProps<State extends object> =
    | (FormController<State> & { children?: UINode | ((this: void) => UIElement) })
    | { form: FormController<State>; children?: UINode | ((this: void, form: FormController<State>) => UIElement) };

export function renderForm<State extends object, Output>(control: FormController<State>,
    render: (this: void) => Output): Result<Output> {
    return context.run(control, render, control.protect);
}

export function Form<State extends object>(props: FormProps<State>): UIElement {
    if ("form" in props) {
        const { form, children } = props;
        const result = renderForm(form, () => typeof children === "function" ? children(form) : Fragment({ children }));
        return result.ok ? result.value : Fragment({ children: result.reason });
    }
    const { children } = props;
    const result = renderForm(props, () => typeof children === "function" ? children() : Fragment({ children }));
    return result.ok ? result.value : Fragment({ children: result.reason });
}

export function useFormContext<State extends object>(): Result<FormController<State>> {
    const control = context.use();
    return control === undefined ? missingForm : ok(control as FormController<State>);
}

export interface FormFieldControl<Value, Name extends string = string> extends FormBinding<Value, Name> {
    readonly error: FormField<Value>["error"];
    readonly errors: FormField<Value>["errors"];
    readonly touched: FormField<Value>["touched"];
    readonly dirty: FormField<Value>["dirty"];
}

export function useFormField<State extends object, Name extends Key<State> = Key<State>>(name: Name,
    control: FormController<State>): FormFieldControl<State[Name], Name>;
export function useFormField<State extends object, Name extends Key<State> = Key<State>>(name: Name):
    Result<FormFieldControl<State[Name], Name>>;
export function useFormField<State extends object, Name extends Key<State>>(name: Name, control?: FormController<State>) {
    const form = control === undefined ? useFormContext<State>() : ok(control);
    if (!form.ok) return form;
    const { error, errors, dirty, touched } = form.value.field(name);
    const binding = { ...form.value.register(name), error, errors, dirty, touched };
    return control === undefined ? ok(binding) : binding;
}

export function Field<State extends object, Name extends Key<State> = Key<State>>(props: {
    name: Name;
    control?: FormController<State>;
    render(this: void, field: FormFieldControl<State[Name], Name>): UIElement;
}): UIElement {
    if (props.control) return props.render(useFormField(props.name, props.control));
    const field = useFormField<State, Name>(props.name);
    return field.ok ? props.render(field.value) : Fragment({ children: field.reason });
}
