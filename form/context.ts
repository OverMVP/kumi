import { Fragment, createContext, fail, ok, type Result, type UIElement, type UINode } from "@kumi/core";
import type { FormBinding, FormController, FormField } from "./index";
import type { Key } from "./values";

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
