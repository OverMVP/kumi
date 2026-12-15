# Components

A component is a function that takes one props object and returns TSX. Kumi runs it once, when it mounts. After that, only the parts bound to changing data update.

```tsx
import type { Binding, NodeRef } from "@kumi/core";
import styles from "@kumi/styles/modules/greeting/ui/Greeting";

interface GreetingCardProps {
    readonly message: Binding<string>;
    readonly ref?: NodeRef<"frame">;
}

export function GreetingCard(props: GreetingCardProps) {
    return (
        <div className={styles.card} nodeRef={props.ref}>
            <span className={styles.message} value={props.message} />
        </div>
    );
}
```

Rules for every component:

- **PascalCase name**, the same in the declaration, the export and the JSX tag.
- **One typed, read-only props object.**
- **An optional `ref`** in the props, forwarded to the component's main element with `nodeRef` (or `ref` for another component).
- **Changing data comes in as a binding**: a ref, a computed value or a store field ref. Do not read `.value` once at setup and pass the number; pass the ref itself.

## Bindings

`Binding<T>` accepts a plain value, a ref or a computed value. Pass whichever you have:

```tsx
<span value="Ready" />
<span value={message} opacity={active.value ? 1 : 0.5} />
<span value={computed(() => String(count.value) + " left")} />
```

## Elements

| Tag | Use |
| --- | --- |
| `div` (or `box`) | A frame for layout. Takes classes, `shown`, `opacity`, `anchor` and events. |
| `span` (or `text`, `h1`–`h3`) | Text. Set the text with `value` or children. |
| `button` | A clickable frame. `onClick`, `checked`, `disabled`, `secureAction` for protected actions, `secureActionSlot` for action bar slots, and `secureUnit` for native targeting. `secureUnitMenu` enables the unit menu and `secureUnitPing` enables the native ping binding on that unit. |
| `image` | Packed artwork: an imported PNG or a file in `Assets`. |
| `texture` | A texture from the game, such as an icon FileID, that can change. |
| `cooldown` | A cooldown swipe for a timing value or a boxed client duration. `countdown` shows the client's numbers, `edge` and `swipe` shape a recharge timer. |
| `input` | `type="text"`, `"search"`, `"checkbox"` or `"range"`. |
| `select` / `option` | A dropdown list. |
| `scrollview` | A scrolling area. |
| `statusbar` | A progress bar. Set `orientation` to `"VERTICAL"` for bottom-to-top fill. |

### Smooth scrolling

```tsx
<scrollview height={180} contentHeight={listHeight} smooth>
    {rows}
</scrollview>
```

Set `smoothScroll: true` in the app theme to enable smooth wheel movement in default native viewports. `smooth={false}` overrides the theme on an individual viewport. CSS scroll boxes follow the same theme and Reduce Motion setting. Use `setScrollOffset` from `@kumi/wow` for immediate resets and scrollbar dragging. A custom `scrollArea` factory owns its wheel handling.

For a custom clipped viewport, use `createScrollMotion(scope, { smooth, readOffset, readRange, applyOffset })` from `@kumi/wow`. Pass wheel deltas to `wheel`, use `setOffset` for an immediate move, and call `cancel` when the viewport is hidden. The controller also cancels when its owning scope closes.

### Smooth progress bars

```tsx
<statusbar min={0} max={maxHealth} value={health} smooth resetKey={unitRevision} />
```

`smooth` uses the client's native interpolation for value changes. The first value and changes to `resetKey` apply immediately. Range changes also apply immediately unless `smoothRange` is enabled. With both options, the client interpolates new bounds and values while the same source owns the bar. Change the key in the same batch as the other bindings when a different source takes over the bar. An app theme's `reduceMotion` policy stops any running interpolation and applies the latest value immediately. Clients without native interpolation also apply values immediately.

Use `statusBarValue` from `@kumi/wow` to pass opaque WoW numbers into these bindings. Keep the same wrapper for an opaque bound until its source or range changes.

Use `createStatusBarWriter` from `@kumi/wow` when an event handler needs to update an owned native bar directly.

```ts
import { createStatusBarWriter } from "@kumi/wow";

const writeBar = createStatusBarWriter(nativeBar, { smooth: true });
writeBar(0, 100, 35, sourceRevision);
```

Create one writer per bar and let it own the range and value for as long as it is in use. The writer remembers the last update, so use it for subsequent writes instead of attaching reactive range or value bindings to the same bar. It accepts `smoothRange`, an optional `reduceMotion` callback, and the same `resetKey` argument as a JSX bar. Wrap opaque numbers with `statusBarValue` before passing them to the writer.

### Native text formatting

Use `nativeTextFormat` on a text element with one string argument to format it through the client's FontString. For example, `<span value={rate} nativeTextFormat="(%s)" width={60} height={18} />` adds parentheses around a readable or opaque string. Give opaque text explicit dimensions because the client can also hide its measured size.

## Lists

Write a list with `.map` over a ref's value. Give each row a stable `key`:

```tsx
{plugins.value.map(plugin => (
    <Toggle key={plugin.id} label={plugin.title} value={ref(plugin.enabled)} onChange={...} />
))}
```

The compiler turns `ref.value.map(...)` into a list that adds, moves and removes only the rows that changed. For a store field, take the ref with `storeToRefs(store)` first; a plain property read such as `store.items.map(...)` renders once.

## Show and hide

Use `shown` with a boolean binding. The element keeps its state while hidden.

```tsx
<Button label="Reload UI" shown={reloadRequired} onClick={reload} />
```

## Events

`onClick`, `onPointerEnter`, `onPointerLeave` on frames, text, images and buttons. Buttons also have `onMove`, `onMoveEnd`, `onMoveCancel` to drag, and `onReceiveDrag` to accept a dragged item or spell. Inputs have `onChange`, `onBlur`, `onEnter`, `onEscape`.

Use `<button clickMaxDuration={0.45} onClick={toggle} onMove={move} onMoveEnd={save} />` for a handle that opens on a short click and moves on drag. The duration is in seconds. A dragged pointer gesture or a hold beyond this duration skips the application's `onClick` handler. Native secure actions keep their normal click behavior.

For a range input, use `onChange` to update a local draft and bind `value` to that draft. Use `onCommit` to apply it when the left mouse button is released. Use `onCancel` to discard the draft if the control hides or becomes disabled during the gesture.

## Extension points

A component can leave room for other modules, for example for plugins:

```tsx
<Extensions name="hud.footer" />
```

Any module can add components there:

```ts
const metadata = { id: "playtime", extensions: { "hud.footer": PlaytimeBadge }, providers: [], exports: {} } as const;
```

The added components appear when the module starts and disappear when it stops.

## Where components go

- `src/shared/ui`: reusable controls that know nothing about your data. They take everything through props.
- `src/modules/<feature>/ui`: the feature's components. They may read the feature's stores.
- `src/modules/<feature>/widgets`: bigger screens built from components: a HUD panel, a page's content.
