# Forms

`useForm` connects inputs to values, validates them and saves them. Most settings pages bind a form straight to a store.

## A settings form

```tsx
import { Form, useForm, type FormIssue } from "@kumi/form";

interface Settings { style: GreetingStyle; showHud: boolean; opacity: number }

function validate(this: void, values: Readonly<Settings>): readonly FormIssue[] {
    return values.opacity < 30 ? [{ path: ["opacity"], message: "Opacity must be at least 30." }] : [];
}

export function GreetingSettings() {
    const greeting = useGreetingStore();
    const form = useForm<Settings>({
        defaultValues: GREETING_DEFAULTS,
        values: greeting,                    // read the current values from the store
        commit: greeting.updateSettings,     // save each valid change through a store action
        validate,
    });
    return (
        <Form form={form}>
            {() => (
                <div>
                    <Choice {...form.register("style")} options={STYLES} />
                    <Toggle {...form.register("showHud")} label="Show panel" />
                    <Slider {...form.register("opacity")} label="Opacity" min={30} max={100} />
                </div>
            )}
        </Form>
    );
}
```

`form.register(name)` returns `value`, `onChange`, `onBlur` and a focus `ref`. Spread it into a control whose props use those names, like the controls in `src/shared/ui`.

- A valid change goes to `commit` right away. An invalid one stays in the form and shows its message in `form.issues`.
- `form.reset()` writes the default values. `form.revert()` drops edits that were not saved.
- `useFormContext()` returns the controller of the nearest `<Form>`, for controls deep inside it.

## A form that is not a store

Leave out `values` and `commit` to keep values inside the form, and save them yourself:

```tsx
const search = useForm({ defaultValues: { query: "" } });
const submit = search.handleSubmit(values => { results.find(values.query); });
```

## Writing a control

A control takes `value` as a binding and reports changes:

```tsx
interface ToggleProps {
    readonly label: string;
    readonly value: ReadonlyRef<boolean>;
    readonly ref?: FocusRef;
    onChange(this: void, value: boolean): void;
    onBlur?(this: void): void;
}
```

A range input also accepts bindings for `min` and `max`. When the bounds change, the mounted slider updates and cancels any in-progress pointer adjustment. Equal bounds pin and disable the slider. Reversed bounds are invalid.

See `src/shared/ui/Toggle.tsx`, `Slider.tsx` and `Choice.tsx` in a new project.
