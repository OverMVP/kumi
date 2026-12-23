---
name: kumi-ui
description: Build Kumi UI - TSX components, widgets, HUD views, window pages, SCSS styles, forms and animations. Use when adding or changing anything the player sees in a Kumi addon.
---

# Build UI

Create a recurring `createFrameJob` once per scope, check its Result and schedule the same handle from effects. Read the latest state at execution. Keep keyed row identity stable. Let CSS and the native layout root own measurements. For a borrowed panel, request `updateAppearance()` for hover, `updateContent()` for text and `updateLayout()` when geometry changes. Retry deferred work when its blocker clears.

Compose focused JSX components. Use adjacent CSS modules for flow, alignment, gaps, padding, and visual dimensions. Bind settings-driven dimensions through CSS variables. Use CSS insets for overlays within an owned container. Use `-kumi-anchor: top-right -8px 6px` for a parent-relative point. CSS Y grows downwards. Bind configurable points and offsets through CSS variables. Reserve `anchor` for native frame relationships, secure input geometry, and positions driven by the client.

Use `formatCount` from `@kumi/utils` for integer counters. Store translated noun forms once alongside the addon’s labels. Bind the formatted string to the text control.

## A component (`ui/`)

```tsx
import type { Binding, NodeRef } from "@kumi/core";
import styles from "./Loot.module.css";

interface LootRowProps {
    readonly label: string;
    readonly value: Binding<string>;
    readonly ref?: NodeRef<"frame">;
}

export function LootRow(props: LootRowProps) {
    return (
        <div className={styles.row} nodeRef={props.ref}>
            <span className={styles.label} value={props.label} />
            <span className={styles.value} value={props.value} />
        </div>
    );
}
```

One read-only props object, an optional `ref`, changing data as bindings.

## A widget (`widgets/`)

Widgets read stores and compose components:

```tsx
export function LootPanel() {
    const loot = useLootStore();
    const { gained } = storeToRefs(loot);
    return <LootRow label="Gold" value={() => formatMoney(gained.value)} />;
}
```

- On screen all the time: list it in the module's `views`.
- As a window page: create `src/app/routes/(window)/<name>/page.tsx` with `export const title = "..."` and `export default function Page() { return <LootPanel />; }`.
- As a plugin page: list `{ path, title, component }` in the module's `pages`.

## Bindings

- Pass changing data as bindings: a ref, a store field from `storeToRefs`, or a getter such as `value={() => formatMoney(gained.value)}`. Never read `.value` once in setup: the value would not update.
- A getter or an inline `computed(() => …)` in a JSX attribute becomes a light `derived` getter ref. Keep `computed` in a variable only when several readers share it.
- Mount a rarely shown part only while it is needed, with a keyed list of zero or one item: a hidden element still costs memory.

## Styles

`ui/Loot.module.css` next to the components; import it from `./Loot.module.css`. Define shared CSS variables in `src/shared/styles/tokens.css` and use `var(--…)` in modules and inline JSX colors. Run `npm run check` once after adding a stylesheet. Supported properties: flex layout, sizes, margin, padding, position, colors, borders (`border`, `border-width`, `border-color`, `border-radius` 0-9/11/12px), font size and weight, states `:hover :active :focus :disabled :checked`.

## Lists

`{rows.value.map(row => <LootRow key={row.id} ... />)}` over a ref. For a store field: `const { rows } = storeToRefs(store)`.

The map runs again whenever its source notifies, and a row whose root holds a `ref` or `nodeRef` is mounted from scratch each time. A source that builds a new array on every change, such as `computed(() => ids.map(...))`, would rebuild every row. Give it a content comparison: `deepRef([...])`, `followRef(read, { equals: structuralEquals })` for a plain value, or `computed(read, { equals: structuralEquals })` with `structuralEquals` from `@kumi/wow`. Read no ref while a component in a row is set up, and tell a ref from other values with `isRef(x)`, not `"value" in x`.

## Forms

```tsx
const form = useForm<Settings>({ defaultValues: DEFAULTS, values: store, commit: store.updateSettings, validate });
<Form form={form}>{() => <Toggle {...form.register("enabled")} label="Enabled" />}</Form>
```

## Animation

```tsx
const refresh = useAnimation(presets.fadeIn({ from: 0.25 }));
watch(() => count.value, () => { refresh.play(); });
<span ref={refresh.ref} value={label} />
```

Text: alpha presets (`fadeIn`, `flash`, `pulse`). Scale presets (`popIn`, `hop`) on icons and frames only: scaling text stretches it.

Reusable controls go in `src/shared/ui` and take everything through props.
