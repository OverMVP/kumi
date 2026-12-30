# JSX components and headless controls

The [attempt counter](stores.md) and its [settings form](forms.md) now share the Home page. This chapter adds two controls to that page. A collapsible section keeps the editor out of the way. A row of check buttons lets you flag any of the last three attempts for review.

Both controls use `kumi/ui`. The SDK handles interaction and exposes the parts you can style. You choose which parts to render, where to put them and which component owns their state.

## Where components go

| Location | Responsibility in this example |
| --- | --- |
| `src/shared/ui/` | `Section` and `CheckButton` work with any feature. They receive data through props. |
| `src/modules/greeting/ui/` | `AttemptCounter` reads the store. `ReviewFlag` owns the check state of one attempt. |
| `src/modules/greeting/widgets/` | The existing `GreetingOverview` assembles the Home page. |

A component runs its setup when an instance mounts. A local `ref` belongs to that instance. Passing a binding lets a mounted control update without running setup again. The starter handles mounting and cleanup.

## Build a section with Collapsible

Use the starter's existing button and label styles. The section needs one new rule to lay out its children vertically.

**`src/shared/ui/Section.module.css`**

```css
.body {
    display: flex;
    flex-direction: column;
}
```

**`src/shared/ui/Section.tsx`**

```tsx
import type { Binding, UINode } from "@kumi/core";
import { ref } from "@kumi/state";
import styles from "@kumi/styles/shared/ui/Controls";
import layout from "@kumi/styles/shared/ui/Section";
import { Collapsible, useCollapsible } from "kumi/ui";

interface SectionProps {
    readonly title: Binding<string>;
    readonly children: UINode;
}

export function Section({ title, children }: SectionProps) {
    const open = ref(false);
    const state = useCollapsible(open, (next) => {
        open.value = next;
    });

    return (
        <>
            <Collapsible.Trigger className={styles.button} state={state}>
                <span className={styles.label} value={title} />
            </Collapsible.Trigger>
            <Collapsible.Content className={layout.body} state={state}>
                {children}
            </Collapsible.Content>
        </>
    );
}
```

`useCollapsible` pairs the open state with a toggle handler. Both parts receive the same controller. The trigger renders an unstyled button and tracks its checked state. The content renders a frame and binds its visibility to the open state.

The fragment groups the siblings without creating a frame. Add `Collapsible.Root` only if you need a separate layout container. The parent already arranges these children in a column.

### Show and hide

Wrap the existing settings editor. Keep the counter outside the section so it stays visible.

**`src/modules/greeting/widgets/GreetingOverview.tsx`**

```diff
+import { Section } from "../../../shared/ui/Section";
 import { Button } from "../../../shared/ui/Button";
```

**`src/modules/greeting/widgets/GreetingOverview.tsx`**

```diff
-            <CounterSettings />
+            <Section title="Counter settings">
+                <CounterSettings />
+            </Section>
             <AttemptCounter />
```

The starter window has a fixed height. Let Home scroll when the editor or another plugin adds more content than the page can show.

**`src/modules/greeting/ui/Greeting.module.css`**

```diff
 .overview {
+    flex-grow: 1;
+    min-height: 0;
+    overflow: scroll;
     display: flex;
```

**Check the lifetime.** Open **Counter settings**, clear the name and collapse the section. When you reopen it, the input should still be empty and its validation error should still be visible. The content uses `shown`, so hiding the form keeps its draft. Click **Discard draft** before continuing.

## Style a headless checkbox

The review control is a text button with a small dot when selected. The parent supplies the state. This lets a row own a temporary flag or a form supply a persistent preference.

**`src/shared/ui/CheckButton.module.css`**

```css
.root {
    width: 124px;
    height: 28px;
    border: 1px solid var(--color-line);
    border-radius: 4px;
    background-color: var(--color-control);
}

.root:hover {
    border-color: var(--color-edge);
}

.root:checked {
    background-color: var(--color-selected);
    border-color: var(--color-gold);
}

.dot {
    position: absolute;
    left: 8px;
    top: 9px;
    width: 10px;
    height: 10px;
    color: var(--color-gold);
}

.label {
    position: absolute;
    inset: 0 6px 0 24px;
    font-size: 13px;
    text-align: left;
    color: var(--color-text);
}
```

**`src/shared/ui/CheckButton.tsx`**

```tsx
import type { NodeRef } from "@kumi/core";
import type { ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/shared/ui/CheckButton";
import { Checkbox } from "kumi/ui";
import { artwork } from "../api/native-art";

interface CheckButtonProps {
    readonly label: string;
    readonly checked: ReadonlyRef<boolean>;
    readonly ref?: NodeRef<"button">;
    onChange(this: void, checked: boolean): void;
}

const dot = artwork("Dot");

export function CheckButton(props: CheckButtonProps) {
    return (
        <Checkbox.Root className={styles.root} checked={props.checked} onChange={props.onChange} nodeRef={props.ref}>
            <Checkbox.Indicator className={styles.dot} checked={props.checked} src={dot} nativePixelSnap={false} />
            <span className={styles.label} value={props.label} />
        </Checkbox.Root>
    );
}
```

`Checkbox.Root` handles clicks and calls `onChange` with the next boolean. The caller must write that value to the source. The root's `:checked` style and the indicator both follow the same ref. The label is an ordinary text region. There is no separate frame for the dot.

The starter includes `Assets/Art/Dot.tga`. Its [artwork helper](../templates/addon/src/shared/api/native-art.ts) builds the addon-relative texture path. Resolving this constant once lets every instance use the same image description. Each button still owns its own rendered indicator.

### Bindings

| Prop | Use it when |
| --- | --- |
| `readonly label: string` | A value stays fixed for the lifetime of a row, such as an attempt number. |
| `readonly title: Binding<string>` | The component accepts a literal, a ref or a computed value. Pass it through to `value`. |
| `readonly checked: ReadonlyRef<boolean>` | A control needs a live source and reports edits through a callback. |
| `readonly children: UINode` | The parent supplies the content. |
| `readonly ref?: NodeRef<"button">` | A caller needs to focus or inspect the mounted button. Forward the optional ref to its `nodeRef`. |

For a component that just displays a value, prefer a binding. Reading `checked.value` into a local boolean during setup would capture only the initial state. See [bindings in JSX](reactivity-and-hooks.md#bindings-in-jsx).

## Lists

Give each visible attempt a small component. Its check state should follow the attempt as newer entries push it to the right.

**`src/modules/greeting/ui/ReviewFlag.tsx`**

```tsx
import { ref } from "@kumi/state";
import { CheckButton } from "../../../shared/ui/CheckButton";

export function ReviewFlag({ attempt }: { readonly attempt: number }) {
    const checked = ref(false);

    function change(next: boolean) {
        checked.value = next;
    }

    return <CheckButton label={"Review #" + attempt} checked={checked} onChange={change} />;
}
```

Add the layout for the counter and its recent attempts.

**`src/modules/greeting/ui/AttemptCounter.module.css`**

```css
.counter {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.recent {
    display: flex;
    gap: 8px;
    height: 28px;
}
```

Replace the original counter component with this version. The store and settings form stay unchanged.

**`src/modules/greeting/ui/AttemptCounter.tsx`**

```tsx
import { computed, ref, storeToRefs } from "@kumi/state";
import layout from "@kumi/styles/modules/greeting/ui/AttemptCounter";
import styles from "@kumi/styles/modules/greeting/ui/Greeting";
import { Button } from "../../../shared/ui/Button";
import { useCounterStore } from "../model/counter.store";
import { ReviewFlag } from "./ReviewFlag";

export function AttemptCounter() {
    const counter = useCounterStore();
    const { label, showTotal } = storeToRefs(counter);
    const feedback = ref("");
    const recent = ref<number[]>([]);
    const showRecent = computed(() => showTotal.value && recent.value.length > 0);

    function add() {
        const result = counter.increment();
        if (!result.ok) {
            feedback.value = result.reason;
            return;
        }
        feedback.value = "";
        recent.value = [counter.count, ...recent.value.slice(0, 2)];
    }

    return (
        <div className={layout.counter}>
            <div className={styles.row}>
                <span className={styles.rowLabel} value={label} />
                <Button label="Add attempt" onClick={add} />
                <span className={styles.hint} value={feedback} />
            </div>
            <div className={layout.recent} shown={showRecent}>
                {recent.value.map((attempt) => (
                    <ReviewFlag key={attempt} attempt={attempt} />
                ))}
            </div>
        </div>
    );
}
```

The counter advances only after a successful write. The view then prepends the new number and keeps the previous two. The total persists across reloads. The review list belongs to this view and starts empty on a new mount.

Kumi compiles `recent.value.map(...)` as a reactive list. The source supplies the membership and order. The key identifies a row. Its position can change without losing the local flag.

- The number is unique here because the example only increments the count. If the feature later supports resets or multiple sessions in one list, use a stable attempt ID.
- For a list stored in a store field, take its ref with `storeToRefs` first. Use `items.value.map(...)` and return a keyed element from the callback.
- Keep changing row data in bindings on the row. Reading a signal while constructing every row can make the list do extra work on each update.

### Verify row identity

1. Enable **Show total** and click **Add attempt**. Check the first review button.
2. Add a second attempt. The first button should move right with its dot. The new button starts unchecked.
3. Disable **Show total**, then enable it again. The marked attempt should still be marked.
4. Add two more attempts. The original entry drops out. Its mark should disappear with it.

## Choose a control

| Need | Start with |
| --- | --- |
| A simple field | `input` with `type="text"`, `"search"`, `"checkbox"` or `"range"`. A checkbox takes `checked`. Text fields and sliders take `value`. |
| A single choice | `select` with `option` children, or `RadioGroup` for visible alternatives. |
| A custom toggle or slider | `Checkbox`, `Switch` or `Slider`. Supply artwork and styles only for the parts you use. |
| Pages or expandable sections | `Tabs`, `Collapsible` or `Accordion`. Use a separate collapsible for each independently open section. |
| A popup | `Popover`, `DropdownMenu`, `Select`, `Tooltip` or `Dialog`. |
| Scrolling content | CSS [scrolling](styling.md#scrolling), `scrollview`, `ScrollArea`, `VirtualList` or `Carousel`. |

The [intrinsic controls example](../examples/IntrinsicControls.tsx) combines four fields in one local preview. To try it in the starter, omit the SDK repository’s explicit `createElement` import and supply CSS classes for `group`, `field`, `toggle` and `summary`. Change the title, scale and direction to see the summary update. Uncheck **Show preview** to hide it and disable the other fields.

The [starter slider](../templates/addon/src/shared/ui/Slider.tsx) wraps a range input for use with forms. The [UI exports](../ui/index.ts) list the available compound parts and hooks.

## Events

- Use `onClick` for a button and `onPointerEnter` / `onPointerLeave` for hover. Text inputs support `onChange`, `onBlur`, `onEnter` and `onEscape`.
- On a native range input, `onChange` reports a draft during a drag. Use `onCommit` to apply the draft on release and `onCancel` to discard it when the control hides or becomes disabled. `Slider.Root` manages that draft for you. By default it publishes a changed value on release. Set `live` for continuous updates.
- For a draggable button, use `onMove`, `onMoveEnd` and `onMoveCancel`. Set `clickMaxDuration={0.45}` to limit the application click to a short press. A drag or a longer hold skips the handler. This does not change native secure actions. Use `onReceiveDrag` to accept a dragged spell or item.

## Elements

| JSX | Purpose |
| --- | --- |
| `div`, `box` | Layout frames. Use a fragment to group children without a layout box. |
| `span`, `text`, `h1`–`h3` | Text from `value` or children. For one client string, `nativeTextFormat="(%s)"` adds parentheses. Set explicit dimensions in CSS when the client can hide the string's measurements. |
| `image`, `texture` | Packed [artwork](styling.md#images) or a game texture such as an icon FileID. |
| `button` | Clicks, checked and disabled state. For protected interactions, see [secure buttons](../ui/secure-button.ts) and [combat components](../examples/CombatParts.tsx). |
| `cooldown` | A timing value or a client duration with optional countdown numbers, edge and swipe. |
| `statusbar` | Progress over a range. Use `orientation="VERTICAL"` for bottom-to-top fill. |

### Smooth scrolling

`smoothScroll` in the app theme enables smooth wheel movement in default viewports. An individual `scrollview` can override it with `smooth` or `smooth={false}`. CSS scroll boxes follow the theme and Reduce Motion settings. [Configure the wheel duration](animation.md#wheel-scrolling) to adjust the timing without changing the distance per notch.

### Smooth progress bars

Set `smooth` to interpolate value changes. The first value and a changed `resetKey` apply immediately. When the displayed unit changes, update the key and data together. The previous unit's progress should never animate into the next one's. Range changes apply immediately unless `smoothRange` is enabled. Reduce Motion and clients without interpolation use immediate values.

For unit health, start with the [target HUD](../README.md#target-health-hud). Keep opaque client values in the SDK's unit bindings.

## Charts

Use `useChart` to share points, step mode and stroke geometry between independent layers. Sort points by x. Mark the first observation after missing data with `gapBefore: true` to interrupt both the stroke and the area. For interactive marks, read `state.positions.value` for normalized coordinates inside the stroke, measured from the bottom left. Multiply each fraction by the plot size less the thickness and add half the thickness. By default, the range includes zero and `stepped` holds the previous value until the next sample. Pass a ref or a derived ref and replace its array on changes. Use `usePieChart` for clockwise sectors from twelve o'clock. Supply positive weights and hex colors. The addon owns labels, empty content, legends and layout.

For comparisons, create one `const scale = useChartScale([observed, reference])` and pass it to both `useChart(observed, { scale })` and `useChart(reference, { scale })`. All visible lines, areas and points use the same time and value axes. Use matching thickness and layer dimensions. A shorter series starts at its first sample. Empty series leave the other layers visible. The scale fits the observed range with 8% padding on either side. Set `{ includeZero: true, padding: 0 }` to start a nonnegative axis at zero with no extra space. The derived scale exposes `start`, `span`, `low` and `high` for custom labels and is undefined without readable samples.

```tsx
import { ref } from "@kumi/state";
import { Chart, PieChart, useChart, usePieChart } from "kumi/ui";

export function ExamplePlots() {
    const trend = useChart(ref([{ x: 0, y: 0 }, { x: 3, y: 7 }, { x: 10, y: 9 }]), { stepped: true });
    const shares = usePieChart(ref([{ value: 1, color: "#98e6bf" }, { value: 3, color: "#ffcf80" }]));
    return (
        <div>
            <Chart.Root width={240} height={72}>
                <Chart.Line state={trend} width={240} height={72} color="#98e6bf" />
                <Chart.Empty state={trend}><text value="No samples" /></Chart.Empty>
            </Chart.Root>
            <PieChart.Root width={80} height={80}>
                <PieChart.Sectors state={shares} width={80} height={80} />
            </PieChart.Root>
        </div>
    );
}
```

In a sized root, give `Chart.Area` and `Chart.Line` the same CSS class with `position: absolute` and `inset: 0` to layer a fill under a stroke. Place the area first. Each layer and `PieChart.Sectors` reuses native regions up to the largest series drawn during that mount. Bound the number of samples to what the display can show. A layer hides its regions when its source becomes empty or the host unmounts.

Use `useChart(points, { smooth: true })` for a continuous trend. Both line and area pass through the original samples and stay within the bounds of each interval. Gaps interrupt the curve. Use `stepped: true` for discrete changes, which takes precedence over smoothing. Set `index="last"` on `Chart.Point` to follow the latest sample. Both layers accept a color ref for live theme changes.

For a uniform fill at ten percent opacity, use `<Chart.Area state={trend} gradient={false} opacity={0.1} />`. This leaves the stroke and markers at their own opacity.

For soft edges, pass a white texture path to `Chart.Line` through `strokeTexture`. Keep the middle 60% opaque and fade the outer 20% on each side to transparent along the vertical axis. The renderer tints the texture and allows extra width for the fade. It keeps gaps between runs.

Use `gapBefore: true` on a sample to interrupt the line and fill when observations are missing. `Chart.Point` still exposes that observation. Its zero-based `index` selects a sample. The part supplies reactive `--chart-x` and `--chart-y` percentages from the top left and hides itself when the sample disappears. Give the point absolute positioning, `left: var(--chart-x, 0%)` and `top: var(--chart-y, 0%)`. Put points in an overlay with a one-pixel inset to match the stroke. Put your own image or accessible button inside each point. For custom overlays, `state.positions.value` also provides normalized coordinates from the bottom left.

## Extension points

A parent can reserve a named slot with `Extensions`. A module contributes a component under that name in its `extensions` map. Kumi adds the contribution when the module starts and removes it when it stops. See [plugins](plugins.md) for how the starter packages optional features.
