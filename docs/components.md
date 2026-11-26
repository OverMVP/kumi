# Components and forms

Use `@kumi/core` for JSX primitives, `@kumi/state` for reactivity, and `@kumi/wow` to mount a frame in WoW. With classic JSX, set `jsxFactory` to `createElement`, set `jsxFragmentFactory` to `Fragment`, and include `src/jsx.d.ts`. Import the named factories used in the file. The automatic JSX runtime is available through `@kumi/core/jsx-runtime`. Custom component names use PascalCase.

## Intrinsic elements

[Panel.tsx](../examples/Panel.tsx) uses `<box>`, `<h2>`, `<text>`, and `<button>`. Text, headings, and buttons accept a text child or a `value` binding. Use `<image>` for imported assets and `<input>` and `<select>` for native controls. `<span>` accepts the same text props as `<text>`. `<frame>` remains available as another spelling of `<box>`.

`<>…</>` and `<Fragment>` group children without adding a frame. A mounted WoW view owns one root frame, so a fragment used at the root must contain that one frame. JSX records a string or number `key` on the element.

Hosts can augment `CustomElements` from `@kumi/core` and consume the resulting node in their own renderer. For example, a host can add `"settings-group": { label: string }` and write `<settings-group label="Display">…</settings-group>`. Both JSX runtimes preserve the declared kind and props, the node key, and the normalized children. Choose a tag unique to the host. Existing Kumi tags such as `input`, `select`, and `listbox` retain their native JSX contracts.

Pass `style={styles.panel}` when your build emits CSS rules as property tables. The native style properties include `width`, `height`, `opacity`, `backgroundColor` on frames, and `fontSize` and `color` on text. Explicit size and opacity props take precedence and can be reactive. The host can apply additional rules from `className` through its style adapter.

Text and heading nodes also take `color` and `fontSize` bindings. Use `#rrggbb` for color and a positive size in UI units. These props update the mounted text only. In WoW, `mountNative` accepts a `fontSize(region, size)` option when the host needs to pick a font object for that size.

Native colors accept `#rrggbb` or a token such as `var(--panel, #181820)`. Pass default tokens as
`mountNative(..., { theme: tokens })` and override them on a subtree with `cssVars={{ "--panel": panelColor }}`.
When `panelColor` is a ref, a change repaints the mounted properties that read it. Native layout still uses
the declared dimensions.

For a generated native style, set `backgroundColor` on frames and `color` on text. Pass the default palette in the `theme` mount option and use `cssVars` on a subtree for live overrides. [CSS variables](css-v1.md#variables)

## Class colors

Use `createClassColorLookup()` to share a class-color cache between WoW views. `read(classFile)` returns a readable RGB tuple for calculations. `native(classFile)` returns a boolean followed by the native RGB channels on success, including any secret channels. Forward those channels to a native setter that accepts them. The host chooses the fallback palette. `clear()` invalidates the instance’s cache. `readClassColor(classFile)` uses the standalone default cache.

## Display a status bar

`<statusbar>` takes `min`, `max`, and `value` as static values or bindings, alongside the usual layout props such as `width`, `height`, `anchor`, and `shown`. The WoW renderer applies bounds before the value and updates only the mounted bar. Set `smooth` to use native interpolation where available.

Wrap restricted WoW numbers with `statusBarValue` before storing them in a ref. Keep ordinary numbers as plain values.

```tsx
import { createElement, type StatusBarValue } from "@kumi/core"
import { ref } from "@kumi/state"
import { api, statusBarValue } from "@kumi/wow"

const health = ref<StatusBarValue>(0)
const maximum = ref<StatusBarValue>(1)

function readHealth(unit: string) {
    maximum.value = statusBarValue(api.UnitHealthMax(unit))
    health.value = statusBarValue(api.UnitHealth(unit))
}

const bar = <statusbar width={180} height={14} min={0} max={maximum} value={health} smooth />
```

Pass `part` to identify a bar in the optional `statusbar` mount callback, where the host can apply its own texture or color.

## Lists

Render lists with `map` and a stable `key`. Put `members.value.map(...)` directly in JSX to subscribe that list to changes. A selector such as `visibleMembers().map(...)` tracks refs read by the selector. Replace the ref's array to add, remove, or reorder members. An ordinary array works with the same syntax and renders its current contents. See [KeyedList.tsx](../examples/KeyedList.tsx).

A tracked inline JSX row uses an arrow that returns one JSX element. Put a stable `key` on that element. Each row owns a reactive scope, so a change can update that row and removal releases its subscriptions.

For this example, add the following classes to `src/bar/bar.scss` from the [npm starter](getting-started.md). The build generates the typed class table used below.

```scss
$row-gap: 6px;

.roster {
  display: flex;
  flex-direction: column;
  gap: $row-gap;
  width: 220px;
}

.member {
  color: #e5ecf7;
  font-size: 13px;
}
```

```tsx
// src/bar/Roster.tsx
import type { ReadonlyRef } from "@kumi/state"
import styles from "../../build/bar.styles"

interface Member {
  id: string
  name: string
}

export function Roster({ members }: { members: ReadonlyRef<readonly Member[]> }) {
  return (
    <div className={styles.roster}>
      {members.value.map(member => (
        <span key={member.id} className={styles.member}>{member.name}</span>
      ))}
    </div>
  )
}
```

Mount the component with `mountNative(parent, runtime, () => <Roster members={members} />, { cssFlow: true })`.

The key stays with the member when its position changes. Compatible rows keep their native controls and update bound values and layout. Rows removed from the array release their subscriptions. Keys must be unique strings or finite numbers within a list. WoW retains allocated frames until reload, so use lists with a bounded number of row changes.

For a custom packager, pass TSX source through [`transformJsx`](../builder/jsx-lists.mjs) before compiling it to Lua. A Vite preview can add `viteJsxLists(ts)` from the same module. Both use the same JSX source.

For a pooled row controlled by a native scroll frame, mount with `{ bindings: "manual" }`. Replace the row's
reactive snapshot, call the returned `flushBindings()`, and then hand clicks to the new item. Regular mounts use the
frame scheduler for reactive property updates.

## State inside and outside a component

[Counter.tsx](../examples/Counter.tsx) keeps the click count inside the component and accepts a shared limit from its caller. Each mount creates its own click count. The limit can live in a model, store, or parent component.

```ts
import { ref } from "@kumi/state"

const limit = ref(5)
const mounted = mountCounter(api.UIParent, runtime, limit)

if (mounted.ok) {
    limit.value = 10
    // Call mounted.value.dispose() when removing the view.
}
```

Pass the ref itself to a reactive prop such as `value={label}` or `disabled={disabled}`. Reading `label.value` in a scalar prop takes a snapshot. `mountNative` runs the component once per mount. A bound value updates the corresponding native property while the rest of the tree stays in place. `scope.computed` returns a reactive `Result`, which native bindings unwrap on success.

Text children can contain public strings, numbers, and reactive refs. Headings, text elements, and styled buttons combine those fragments into a single label. An explicit `value` binding takes precedence. Use [reactive text children](text-children.md) for live labels and see [Reactive reads in JSX](reactive-jsx.md) for placing reads in tracked callbacks.

Refs and watchers compare ordinary values with `===`. Pass `{ equals }` to `ref`, `scope.watch`, or the context
`watch` to compare previous and next values with a pure function. `equals: false` invalidates a ref on every
write, or calls a watcher on every reevaluation. Reactive jobs can still coalesce within a frame.
Pass `{ immediate: true }` to call the watcher on its first read. The third argument can still be a boolean.

Use `nativeRef(value)` for a WoW client value that may be secret. A plain watcher on that ref still compares its
results with `===`, so pass `secretSafeEquals` when observing the raw value. Both helpers use strict equality
for readable values and treat a secret operand as changed. Forward the value to a native API that accepts it.

```ts
import { api, nativeRef, secretSafeEquals } from "@kumi/wow";

const health = nativeRef(api.UnitHealth("player"));
scope.watch(() => health.value, value => healthBar.SetValue(value), {
    immediate: true,
    equals: secretSafeEquals,
});
```

Use `statusBarValue` when binding opaque values to a JSX status bar so the binding compares the box.

## Style a native button

A WoW host can supply `NativeViewOptions.createButton(parent, props, scope)` to create an ordinary button with its own art. Return a native Button parented to `parent` and attach its text region with `SetFontString`. The renderer applies layout, text, enabled state, and the caller’s scripts and ref. JSX pointer callbacks run after the host’s pointer scripts. Tie any extra listeners to `scope`. Return `undefined` to use the stock `UIPanelButtonTemplate`. Buttons with `unstyled` follow the plain native path and mount their children.

## Scroll a region

Wrap positioned content in `<scrollview>`. The viewport's `height` stays fixed while `contentHeight` follows the content. `onScroll` receives the current vertical offset in pixels. Use `onShow` to defer data loading and `onHide` to cancel pending work when the viewport closes.

```tsx
import { createElement } from "@kumi/core"

<scrollview fullWidth height={160} contentHeight={contentHeight} onScroll={setOffset}>
    {children}
</scrollview>
```

A WoW host can supply `scrollArea` in `NativeViewOptions` to use its existing scrollbar and scroll motion. For large datasets, bind a fixed pool of rows to the visible range.

## Compose native controls

[IntrinsicControls.tsx](../examples/IntrinsicControls.tsx) shows native JSX controls. Text, search and password inputs take a string `value`. A checkbox takes boolean `checked`, and a range takes numeric `value`, `min` and `max`. A select takes a string `value` and `<option value="key">Label</option>` children or an `items` array. Each `onChange` receives the next value with its inferred type.

[DisplayControls.tsx](../examples/DisplayControls.tsx) shows a checkbox, range input, and select with local refs. `checked` and `value` determine what the control displays. Write the requested value back to the ref in `onChange` to apply it. Pass `disabled` as a boolean or binding. A control without an `onChange` handler displays its value in a disabled state.

Give each option a distinct string value. Provide a `placeholder` for a value with no matching choice. In WoW the select uses the client's retail dropdown template.

Use `<button unstyled>` to compose the button's visual contents from JSX children. Its native frame has no Blizzard button
template. Use `onClick`, `onPointerEnter`, and `onPointerLeave` for interaction. Browser hosts can use `ariaLabel` for an icon-only button.

## Work with RGB colors

`@kumi/utils` exports color operations that work in both hosts and can be used before the UI runtime is installed.

```ts
import { copyRGB, isRGB, mixRGB, type RGB } from "@kumi/utils"

const accent: RGB = [0.95, 0.46, 0.51]
const color = isRGB(savedColor) ? copyRGB(savedColor) : copyRGB(accent)
const shadow = mixRGB(color, [0, 0, 0], 0.3)
```

`isRGB` checks the first three channels for finite numbers. `mixRGB` interpolates each channel without clamping.
`rgbToHex` converts normalized channels to `#rrggbb`. `hexToRGB` accepts six hex digits with an optional `#`
and returns `undefined` for malformed input.

Use `anchor={{ point: "TOP", y: -10 }}` to place a widget relative to its parent. The `<div>` and `<span>` tags
also accept refs or computed values for `width`, `height`, `anchor`, `opacity`, and `shown`. Sizes are in WoW UI
units. Wrap the widget in `Transition` to animate visibility changes. `dispose()` removes subscriptions and handlers
and hides the root immediately. Keep the same mounted frame while showing and hiding it frequently. WoW retains its
frame objects until reload.

```tsx
import { createElement, type Anchor } from "@kumi/core"
import { ref } from "@kumi/state"

const compact = ref(false)
const width = scope.computed(() => compact.value ? 120 : 240)
const anchor = scope.computed<Anchor>(() => ({
    point: "TOP",
    y: compact.value ? -8 : -20,
}))

return <div width={width} height={40} anchor={anchor}>
    <span value="Player menu" />
</div>
```

## Compose components with props and slots

`FC<Props>` describes a function component with typed props and optional `children`. Use `PropsWithChildren<Props>`
when declaring the function directly. `UINode` describes content passed through a prop or between opening and closing
tags. It accepts elements, text, numbers, nested arrays, and empty conditional entries.

```tsx
import { createElement, type FC, type UINode } from "@kumi/core"

interface NoticeProps {
    heading: string
    footer?: UINode
}

const Notice: FC<NoticeProps> = ({ heading, footer, children }) => (
    <div width={240} height={80} anchor={{ point: "TOP", y: -16 }}>
        <span value={heading} anchor={{ point: "TOP", y: -8 }} />
        {children}
        {footer}
    </div>
)

export const NoticeExample = () => (
    <Notice heading="Mythic+" footer={<span value="Ready" anchor={{ point: "BOTTOM", y: 8 }} />}>
        <span value="Algeth’ar Academy" />
    </Notice>
)
```

`<div>` mounts a frame. Set `fullWidth` to span its parent and use `anchor` for the offset. The WoW host can receive
typed frame handles through the optional `frame` callback on `mountNative`. Set `part` on the tag to identify it
to that callback. Use a `Slot` node for a host-owned widget. The `slot` callback receives its parent, name, and scope
and returns a frame or font string. kumi applies the slot's layout and bindings to the returned region.

Use [`<image>`](assets.md) to render local PNG, JPEG, WebP, or TGA files.

Use `unstyled` when the host paints the text input. Text inputs support `onFocus`, `onBlur`, `onEnter(value)`, and `onEscape`. Enter reads the current text, and the callbacks leave focus under the caller's control. A WoW input ref can call `target.blur?.()` to clear focus while the input is mounted. The WoW renderer's optional `input` hook gives a host the mounted EditBox and its scope when it must anchor a native popover or register host-specific cleanup.

## Form state and validation

[AliasForm.tsx](../examples/AliasForm.tsx) puts a form inside a frame. `useForm({ defaultValues, validator })` from `@kumi/form` creates fields by typed key. Spread `form.register(key)` into a controlled input to pass its typed `name`, reactive `value`, `onChange`, and `onBlur`. An existing `form.bind(key)` call returns the same binding. A field exposes `value`, `error`, `touched` and `dirty` as refs. Blur and submit validate the current snapshot. Editing a touched field or a form that has been submitted rechecks errors.

```tsx
import { createElement } from "@kumi/core"
import { useForm } from "@kumi/form"

const { register } = useForm({ defaultValues: { alias: "", zoom: 100 } })
const fields = (
    <div>
        <input {...register("alias")} />
        <input type="range" min={50} max={150} {...register("zoom")} />
    </div>
)
```

`form.submit(save)` returns `{ ok: true, value }` after calling `save`, or `{ ok: false, reason }` on failure. `form.issues` includes all validation issues, including form-level issues with an empty path. `form.reset()` restores the starting values and clears errors, dirty flags, and touched flags.

Use `form.formState` to read a snapshot in an event handler. Omitting keys reads the whole form. A single key returns its current value, and a list returns an object with those keys.

```ts
const zoom = form.formState.getValues("zoom")
const preferences = form.formState.getValues(["alias", "zoom"])
const { dirty, touched, errors } = form.formState.getFieldState("zoom")
```

`getFieldErrors(key)` returns all validation issues under that field. Each issue includes a path, a message, and an optional code. `getFormErrors()` returns issues with an empty path. Use `form.field(key)` for reactive values and errors in a mounted control. `field.error` holds the first message and `field.errors` holds the issue list. Use `setError` and `clearErrors` for field errors from host actions. Use `setFormError` and `clearFormErrors` for errors that apply to the form.

A settings editor can pass a reactive store as `values`. The form reads the store's field refs and validates a candidate before committing a patch. If validation or persistence fails, the edited value remains in the form. `mode` controls when validation messages appear. It accepts `onChange`, `onBlur`, and `onSubmit`.

```ts
const form = useForm({
    defaultValues: { alias: "", zoom: 100 },
    values: preferences,
    validator: preferencesSchema,
    mode: "onChange",
})

form.setValue("zoom", 120)
form.setValues({ alias: "Ada", zoom: 110 })
form.revertField("zoom")
```

`defaultValues` declares the writable fields. Use a concrete own, enumerable default for each field. `setValues` omits nil entries and rejects a concrete value for an unknown key before writing. A single `setValue` requires a concrete value and a declared key. Write errors appear under the field as `form-write` issues. [Form and store values](form-values.md)

`setValues` commits a single patch to a reactive store. `reset` and `resetField` restore defaults. `revert` and `revertField` discard local edits and read the saved values. `handleSubmit(save)` returns a callable that runs the same validation and save as `submit(save)`.

Wrap a settings subtree in `<Form {...form}>` to give descendants access to its controller. The shared JSX transform defers the children of a directly imported `Form` so the nearest form context is active when the children are rendered.

```tsx
import { createElement } from "@kumi/core"
import { Form, useFormField } from "@kumi/form"

function AliasField() {
    const alias = useFormField<{ alias: string }>("alias")
    if (!alias.ok) return <span>{alias.reason}</span>
    const { value, onChange, onBlur, ref } = alias.value
    return <input value={value} onChange={onChange} onBlur={onBlur} ref={ref} />
}

<Form {...form}>
    <AliasField />
</Form>
```

`useFormContext<State>()` returns a Result. Pass an explicit control to `useFormField(name, form)` or `<Field name="alias" control={form} render={...} />` to get the typed field without context. Hosts assembling a page imperatively can use `renderForm(form, render)`. `form.setFocus(name)` requires a mounted, visible control; pass `{ focusFirstError: true }` to `submit` or `handleSubmit` to focus the first available invalid field.

Pass `fields` when individual controls read and write existing state. Each key uses the corresponding value type from `defaultValues`.

```ts
const scale = ref(1)
const form = useForm({
    defaultValues: { scalePercent: 100 },
    fields: {
        scalePercent: {
            get: () => Math.round(scale.value * 100),
            set: percent => { scale.value = percent / 100 },
        },
    },
})
```

Pass the schema directly to `validator`. Use `@kumi/validate` for schemas shared with WoW. The package supports strings, finite numbers, booleans, string enums, fixed tuples, objects, and synchronous refinements. Use `v.rgb()` and `v.rgba()` for three- and four-channel tuples with finite components from 0 to 1. String schemas offer `.trim()` and `.min()`. Number schemas offer `.min()`, `.max()`, and `.int()`.

```ts
import { useForm } from "@kumi/form"
import { v } from "@kumi/validate"

const schema = v.object({ alias: v.string().trim().min(2) })
const form = useForm({ defaultValues: { alias: "" }, validator: schema })
```

A JavaScript host can also pass a Zod schema through the same synchronous contract. Submission passes the form's current values to the save callback. The schema's parsed output is available if you call `safeParse` directly. [Zod safeParse](https://zod.dev/basics?id=handling-errors)

## Explicit errors

[result-pipe.ts](../examples/result-pipe.ts) shows parsing, a fallible transformation, a successful-value transformation, and folding both outcomes. `chain` runs a function returning another Result. `map` wraps a successful value. `fold` converts either branch to an output. WoW hosts can pass `protect` from `@kumi/wow` to `createRuntime(clock, onError, protect)`. It uses Lua's `pcall` and returns a Result. Without a host adapter, callbacks must report errors as values.

`runtime.errors` exposes the most recent queued failure. Pass an error callback to `createRuntime(clock, onError)` when the host should log or display it. Synchronous failures, such as invalid input to `mountNative` or a failed form submission, are returned to the caller.

### Button dragging

```tsx
import { createElement } from "@kumi/core"

<button onDrag={offsetY => moveGuide(offsetY)}
    onDragEnd={offsetY => commitMove(offsetY)} onDragCancel={resetGuide}>
    Reorder
</button>
```

Offsets are in local layout pixels and increase downwards. The WoW renderer starts the gesture from the left mouse button and releases it when the frame hides or the view is disposed.
