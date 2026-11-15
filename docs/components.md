# Components and forms

Use `@kumi/core` for state, `@kumi/ui` for components, and `@kumi/wow` to mount a frame in WoW. With classic JSX, set `jsxFactory` to `UI.createElement` and `jsxFragmentFactory` to `UI.Fragment`, and include `src/jsx.d.ts`. The automatic JSX runtime is available from `@kumi/ui`. Custom component names use PascalCase.

## Intrinsic elements

[Panel.tsx](../examples/Panel.tsx) uses `<box>`, `<h2>`, `<text>`, and `<button>`. Text, headings, and buttons accept a text child or a `value` binding. Use `<image>` for imported assets and `<editbox>`, `<checkbox>`, `<range>`, and `<listbox>` for native controls. `<frame>` remains available as another spelling of `<box>`.

`<>…</>` and `<Fragment>` group children without adding a frame. A mounted WoW view owns one root frame, so a fragment used at the root must contain that one frame. JSX records a string or number `key` on the element. Use `For` when a list can change after mount.

Pass `style={styles.panel}` when your build emits CSS rules as property tables. The native style properties are `width`, `height`, `opacity`, and `fontSize` on text. Explicit size and opacity props take precedence and can be reactive. The host can apply additional rules from `className` through its style adapter.

Text and heading nodes also take `color` and `fontSize` bindings. Use `#rrggbb` for color and a positive size in UI units. These props update the mounted text only. In WoW, `mountNative` accepts a `fontSize(region, size)` option when the host needs to pick a font object for that size.

## Display a status bar

`<statusbar>` takes `min`, `max`, and `value` as static values or bindings, alongside the usual layout props such as `width`, `height`, `anchor`, and `shown`. The WoW renderer applies bounds before the value and updates only the mounted bar. Set `smooth` to use native interpolation where available.

Wrap restricted WoW numbers with `statusBarValue` before storing them in a ref. Keep ordinary numbers as plain values.

```tsx
import * as UI from "@kumi/core"
import { api, statusBarValue } from "@kumi/wow"

const health = UI.ref<UI.StatusBarValue>(0)
const maximum = UI.ref<UI.StatusBarValue>(1)

function readHealth(unit: string) {
    maximum.value = statusBarValue(api.UnitHealthMax(unit))
    health.value = statusBarValue(api.UnitHealth(unit))
}

const bar = <statusbar width={180} height={14} min={0} max={maximum} value={health} smooth />
```

Pass `part` to identify a bar in the optional `statusbar` mount callback, where the host can apply its own texture or color.

## Render a keyed list

[KeyedList.tsx](../examples/KeyedList.tsx) renders rows from a ref. `For` accepts a readonly array, a ref, or a computed result as `each`. `keyBy` returns a unique string or finite number for each item. Use a stable identifier so each retained row keeps its frame and local state across inserts and reordering.

The row function receives the item ref, zero-based index ref, and row scope. Read the refs inside computed values or handlers. Replace the source array to publish inserts, edits, and removals. Bind the row anchor to its index for placement in WoW. Removing a key ends the row scope and removes or hides its view. WoW retains the underlying frame until reload, so use `For` for bounded lists. A duplicate key reports a failure before any mounted row changes.

## State inside and outside a component

[Counter.tsx](../examples/Counter.tsx) keeps the click count inside the component and accepts a shared limit from its caller. Each mount creates its own click count. The limit can live in a model, store, or parent component.

```ts
const limit = UI.ref(5)
const mounted = mountCounter(api.UIParent, runtime, limit)

if (mounted.ok) {
    limit.value = 10
    // Call mounted.value.dispose() when removing the view.
}
```

Pass the ref itself to a reactive prop such as `value={label}` or `disabled={disabled}`. Reading `label.value` while building JSX takes a snapshot. `mountNative` runs the component once per mount. A bound value updates the corresponding native property while the rest of the tree stays in place. `scope.computed` returns a reactive `Result`, which native bindings unwrap on success.

## Compose native controls

[DisplayControls.tsx](../examples/DisplayControls.tsx) shows a switch, slider, and compound select with local refs. `checked` and `value` determine what the control displays. Write the requested value back to the ref in `onChange` to apply it. Pass `disabled` as a boolean or binding. A control without an `onChange` handler displays its value in a disabled state.

Pass `items` directly to `Select.Root` or compose it with `Select.Trigger`, `Select.Content`, and `Select.Item`. Select items use distinct string keys. Provide a `placeholder` for a value with no matching choice. In WoW the select uses the client's retail dropdown template.

## Work with RGB colors

`@kumi/utils` exports color operations that work in both hosts and can be used before the UI runtime is installed. The `@kumi/ui/colors` entry point also exports them.

```ts
import { copyRGB, isRGB, mixRGB, type RGB } from "@kumi/utils"

const accent: RGB = [0.95, 0.46, 0.51]
const color = isRGB(savedColor) ? copyRGB(savedColor) : copyRGB(accent)
const shadow = mixRGB(color, [0, 0, 0], 0.3)
```

`isRGB` checks the first three channels for finite numbers. `mixRGB` interpolates each channel without clamping.
`rgbToHex` converts normalized channels to `#rrggbb`. `hexToRGB` accepts six hex digits with an optional `#`
and returns `undefined` for malformed input.

Use `anchor={{ point: "TOP", y: -10 }}` to place a widget relative to its parent. The `Frame` and `Text` components
also accept refs or computed values for `width`, `height`, `anchor`, `opacity`, and `shown`. Sizes are in WoW UI
units. Wrap the widget in `Transition` to animate visibility changes. `dispose()` removes subscriptions and handlers
and hides the root immediately. Keep the same mounted frame while showing and hiding it frequently. WoW retains its
frame objects until reload.

```tsx
const compact = UI.ref(false)
const width = scope.computed(() => compact.value ? 120 : 240)
const anchor = scope.computed<UI.Anchor>(() => ({
    point: "TOP",
    y: compact.value ? -8 : -20,
}))

return <UI.Frame width={width} height={40} anchor={anchor}>
    <UI.Text value="Player menu" />
</UI.Frame>
```

## Compose components with props and slots

`FC<Props>` describes a function component with typed props and optional `children`. Use `PropsWithChildren<Props>`
when declaring the function directly. `UINode` describes content passed through a prop or between opening and closing
tags. It accepts elements, text, numbers, nested arrays, and empty conditional entries.

```tsx
import * as UI from "@kumi/core"

interface NoticeProps {
    heading: string
    footer?: UI.UINode
}

const Notice: UI.FC<NoticeProps> = ({ heading, footer, children }) => (
    <UI.Box width={240} height={80} anchor={{ point: "TOP", y: -16 }}>
        <UI.Text value={heading} anchor={{ point: "TOP", y: -8 }} />
        {children}
        {footer}
    </UI.Box>
)

export const NoticeExample = () => (
    <Notice heading="Mythic+" footer={<UI.Text value="Ready" anchor={{ point: "BOTTOM", y: 8 }} />}>
        <UI.Text value="Algeth’ar Academy" />
    </Notice>
)
```

`Box` mounts a frame. Set `fullWidth` to span its parent and use `anchor` for the offset. The WoW host can receive
typed frame handles through the optional `frame` callback on `mountNative`. Set `part` on a Box to identify it
to that callback. Use a `Slot` node for a host-owned widget. The `slot` callback receives its parent, name, and scope
and returns a frame or font string. kumi applies the slot's layout and bindings to the returned region.

Use [Image](assets.md) to render local PNG, JPEG, WebP, or TGA files.

## Form state and validation

[AliasForm.tsx](../examples/AliasForm.tsx) puts a form inside a frame. `createForm(defaults, validate)` creates fields by typed key. A field exposes `value`, `error`, `touched` and `dirty` as refs. Bind `value={field.value}`, `onChange={field.set}`, and `onBlur={field.blur}` on an edit box. Blur and submit validate the current snapshot. Editing a touched field or a form that has been submitted rechecks errors.

`form.submit(save)` returns `{ ok: true, value }` after calling `save`, or `{ ok: false, reason }` on failure. `form.issues` includes all validation issues, including form-level issues with an empty path. `form.reset()` restores the starting values and clears errors, dirty flags, and touched flags.

For a browser host with Zod installed, `fromSchema` accepts its synchronous `safeParse` result. In WoW use a TypeScript validation function that compiles to Lua, as in the alias example. The adapter validates the input snapshot. Submission receives that snapshot even when the schema declares transforms. [Zod safeParse](https://zod.dev/basics?id=handling-errors)

```ts
import * as z from "zod"
import { createForm, fromSchema } from "@kumi/core"

const schema = z.object({ alias: z.string().min(2) })
const form = createForm({ alias: "" }, fromSchema<z.input<typeof schema>>(schema))
```

## Explicit errors

[result-pipe.ts](../examples/result-pipe.ts) shows parsing, a fallible transformation, a successful-value transformation, and folding both outcomes. `chain` runs a function returning another Result. `map` wraps a successful value. `fold` converts either branch to an output. WoW hosts can pass `protect` from `@kumi/wow` to `createRuntime(clock, onError, protect)`. It uses Lua's `pcall` and returns a Result. Without a host adapter, callbacks must report errors as values.

`runtime.errors` exposes the most recent queued failure. Pass an error callback to `createRuntime(clock, onError)` when the host should log or display it. Synchronous failures, such as invalid input to `mountNative` or a failed form submission, are returned to the caller.
