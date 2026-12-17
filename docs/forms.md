# Editing store settings with `useForm`

Start with the [attempt counter](stores.md). Its name and **Show total** setting save as you edit them. You should be able to clear the name, toggle the total and finish typing a new name without ever showing a blank label on Home.

The store owns committed settings. The form keeps edits that cannot be saved yet.

## Connect the form to the store

**`src/modules/greeting/model/counter.form.ts`**

```ts
import { useForm, type FormValidator } from "@kumi/form";
import { COUNTER_DEFAULTS, useCounterStore } from "./counter.store";

type Settings = typeof COUNTER_DEFAULTS;

const validate: FormValidator<Settings> = ({ alias }) =>
    alias.trim().length === 0 ? [{ path: ["alias"], message: "Enter a counter name." }] : [];

export function useCounterForm() {
    const counter = useCounterStore();
    return useForm<Settings>({
        defaultValues: COUNTER_DEFAULTS,
        values: counter,
        commit: counter.$patch,
        mode: "onChange",
        validate,
    });
}
```

`defaultValues` defines the editable fields and their reset values. `values` reads the current settings from the live store. `commit` receives a partial update and returns a `Result`. Here the two settings are writable, so the form can use `counter.$patch` directly. The count stays outside the form.

For settings exposed through `readonly`, pass a store action that accepts a partial update. The starter's [GreetingSettings.tsx](../templates/addon/src/modules/greeting/widgets/GreetingSettings.tsx) uses `greeting.updateSettings` this way.

## Build the controls

Use the starter's existing row layout and toggle. Give the text field its own style.

**`src/modules/greeting/ui/CounterSettings.module.css`**

```css
.name {
    width: 180px;
    height: 28px;
    font-size: 14px;
    color: var(--color-text);
    background-color: var(--color-control);
    border: 1px solid var(--color-line);
    border-radius: 4px;
}
```

**`src/modules/greeting/ui/CounterSettings.tsx`**

```tsx
import { computed } from "@kumi/state";
import fields from "@kumi/styles/modules/greeting/ui/CounterSettings";
import styles from "@kumi/styles/modules/greeting/ui/Greeting";
import { Button } from "../../../shared/ui/Button";
import { Toggle } from "../../../shared/ui/Toggle";
import { useCounterForm } from "../model/counter.form";

export function CounterSettings() {
    const form = useCounterForm();
    const name = form.register("alias");
    const status = computed(() => form.issues.value[0]?.message ?? "Changes save automatically.");

    return (
        <div className={styles.settings}>
            <div className={styles.row}>
                <span className={styles.rowLabel} value="Counter name" />
                <input
                    className={fields.name}
                    value={name.value}
                    onChange={name.onChange}
                    onBlur={name.onBlur}
                    ref={name.ref}
                    maxLetters={14}
                />
            </div>
            <div className={styles.row}>
                <span className={styles.rowLabel} value="Show total" />
                <Toggle {...form.register("showTotal")} label="Show total" />
            </div>
            <span className={styles.hint} value={status} />
            <Button label="Discard draft" onClick={form.revert} />
        </div>
    );
}
```

`form.register("alias")` gives the input a live value, change and blur handlers, and a focus ref. The starter's [Toggle](../templates/addon/src/shared/ui/Toggle.tsx) accepts the same binding as a spread. When a control needs its own error message, read `form.field("alias").error`. The status line uses `form.issues` so it can also report a failed save that has no field path.

Place the editor above the counter on Home for this walkthrough. Later you can move it to a settings page without changing the store.

**`src/modules/greeting/widgets/GreetingOverview.tsx`**

```diff
 import { AttemptCounter } from "../ui/AttemptCounter";
+import { CounterSettings } from "../ui/CounterSettings";
```

**`src/modules/greeting/widgets/GreetingOverview.tsx`**

```diff
+            <CounterSettings />
             <AttemptCounter />
```

## Follow an edit through the form

Start with **Attempts: 2** and **Show total** enabled.

| Action | What the form displays | What the store keeps |
| --- | --- | --- |
| Clear the name | An empty input and “Enter a counter name.” | `Attempts` and `true` |
| Turn off **Show total** | The empty input and its error remain | `Attempts` and `false`. The counter reads **Attempts**. |
| Click **Discard draft** | The name returns to **Attempts** | The toggle stays off. |
| Enter **Pulls** and enable **Show total** | Both edits are valid | The counter reads **Pulls: 2**. |
| Run `/reload` | The saved settings reopen | **Pulls: 2** |

For each change, Kumi validates the proposed patch against the **committed** values of the other fields. This lets the toggle save independently of the invalid name. To validate and save two changes together, use `form.setValues({ alias: "Pulls", showTotal: true })` and check its result.

If storage rejects a valid patch, the store rolls back its persisted fields. The form keeps the attempted values and adds an issue with code `store-write`. The user can retry or discard the draft.

Continue with [JSX components](components.md) to collapse the editor without losing a draft and add a list of recent attempts.

## Decide when to show errors

The default mode is `onBlur`. `onChange` gives immediate feedback while typing. `onSubmit` waits for a submission attempt before reporting validation errors. In a form with a commit callback, the mode controls feedback timing. Kumi still checks a proposed change before saving it.

Use `validate` for a function returning issues. Its paths identify the affected fields. Use `validator` instead for a schema with `safeParse`. The [starter form layout](../templates/addon/src/modules/greeting/widgets/GreetingSettings.tsx) wraps its controls in `<Form form={form}>` with a render function. Descendants can then call `useFormContext()` to access the controller. Check the returned result before reading its value.

## Discard or reset

| Operation | Effect on this store-backed form |
| --- | --- |
| `form.revert()` | Drop unsaved edits and errors. Already committed changes stay in the store. |
| `form.reset()` | Commit the defaults for both settings. The count is unchanged. Check the returned result. |
| `form.revertField("alias")` | Drop just the name draft and return to the saved name. |
| `form.resetField("alias")` | Write the default name. |

## Use a slider

The starter's [Slider.tsx](../templates/addon/src/shared/ui/Slider.tsx) accepts the same registered binding for a numeric field. Its `min` and `max` can be reactive. A bounds change updates the mounted control and cancels an active drag. Equal bounds pin and disable the slider. Keep the minimum below or equal to the maximum.

## Save only on submit

For a dialog with an explicit **Save** button, omit `values` and `commit`. The form now owns a local draft. Call `form.submit(save, { focusFirstError: true })` from the button and the input's Enter handler. Validation runs before `save`. Pass the registered focus ref to the input so the form can focus the first invalid field.

[**`examples/AliasForm.tsx`**](../examples/AliasForm.tsx) is a standalone version with caller-supplied styles and a save callback. It clears stale feedback as soon as the user edits again. For a local form, `revert()` returns to the defaults because there is no linked store to read.

The standalone TSX files in `examples/` use the SDK repository’s JSX factory. When copying one into the starter, remove `createElement` from its imports. The starter has automatic JSX support.
