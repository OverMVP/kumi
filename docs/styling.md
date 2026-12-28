# Styling a settings page

Open **Settings** in the [starter addon](getting-started.md). The page already edits the greeting style, HUD visibility and opacity. Give the fields a shared column, keep **Reset panel** visible and stack the labels above their controls when the window narrows.

The [Settings route](../templates/addon/src/app/routes/%28window%29/settings/page.tsx) already renders `GreetingSettings`. Keep that route, the [store](../templates/addon/src/modules/greeting/model/greeting.store.ts) and the [form bindings](forms.md). Only two files change in this chapter.

## Grid layout

At the default window width, each pair of direct children occupies one row. The three greeting buttons belong to one `Choice`, so together they occupy one cell.

| Label column · 120 px | Control column · remaining width |
| --- | --- |
| Greeting | **Friendly** · Formal · Pirate |
| Show panel | On / Off |
| Opacity · 100% | Slider from 30% to 100% |

The starter wraps each pair in a separate flex row. Remove those three row wrappers so all six children participate in the same grid.

1. `.page` fills the route and provides a width for the container query. Its children are the header, scrollable body and footer.
2. `.fields` owns the two columns. Put each label immediately before its control. A separate wrapper around each pair would occupy one cell and break this placement.
3. `grid-template-columns: 120px minmax(0, 1fr)` reserves the label column. After padding and the column gap, the second track takes the remaining width. Its minimum of zero lets the track shrink below its content's preferred width.
4. `grid-auto-rows: 32px` gives every pair the same height. `align-items: center` centers a 22 px switch and a 24 px slider within their respective rows.

The narrow layout uses the same six children. At a **page width of 400 px or less**, one column and `grid-auto-rows: 18px 32px` alternate label and control heights. The extra rows scroll inside the body if needed.

### Choose the breakpoint

The starter's three choice buttons need at least 228 px (three 72 px minimum widths and two 6 px gaps). Add 120 px for labels, 12 px between columns and 32 px of horizontal padding. That gives a minimum of **392 px** before allowing for text or rounding. The example switches at 400 px. Recheck that threshold when you change a font or translate the choices.

## Flex and spacing

Flex handles the parts that flow in one direction. The header has a fixed icon, a growing title and a fixed reset button. The body gets the remaining height with `flex-grow: 1`. Its `min-height: 0` lets it shrink so scrolling stays inside the page. The footer keeps its own height.

Create this CSS module beside the widget.

**`src/modules/greeting/widgets/GreetingSettings.module.css`**

```css
.page {
    display: flex;
    flex-direction: column;
    flex-grow: 1;
    min-height: 0;
    container-type: inline-size;
    container-name: settings;
}

.header {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 44px;
    flex-shrink: 0;
    padding: 0 16px;
    background-image: linear-gradient(to right, var(--color-header), transparent);
}

.icon {
    width: 18px;
    height: 18px;
    color: var(--color-gold);
}

.title {
    flex-grow: 1;
    font-size: 16px;
    text-align: left;
    color: var(--color-text);
}

.reset {
    width: 112px;
    flex-shrink: 0;
}

.body {
    flex-grow: 1;
    min-height: 0;
    overflow: scroll;
}

.fields {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    grid-auto-rows: 32px;
    gap: 10px 12px;
    align-items: center;
    padding: 12px 16px;
}

.label {
    font-size: 14px;
    text-align: left;
    color: var(--color-text);
}

@container settings (max-width: 400px) {
    .fields {
        grid-template-columns: minmax(0, 1fr);
        grid-auto-rows: 18px 32px;
        row-gap: 4px;
    }
}

.footer {
    display: flex;
    align-items: center;
    height: 36px;
    flex-shrink: 0;
    padding: 0 16px 0 32px;
    border-top: 1px solid var(--color-line);
}

.dot {
    -kumi-anchor: left 16px 0;
    width: 8px;
    height: 8px;
    color: var(--status-color, #efbf68);
}

.status {
    flex-grow: 1;
    font-size: 13px;
    text-align: left;
    color: var(--color-muted);
}
```

## Connect the page to the form

Replace the existing widget file. This is the complete component. The heading uses the starter's `Glyph`. The footer has one small image positioned independently of its text.

**`src/modules/greeting/widgets/GreetingSettings.tsx`**

```tsx
import { Form, useForm, type FormIssue } from "@kumi/form";
import { computed } from "@kumi/state";
import { artwork } from "../../../shared/api/native-art";
import { Button } from "../../../shared/ui/Button";
import { Choice } from "../../../shared/ui/Choice";
import { Glyph } from "../../../shared/ui/Glyph";
import { Slider } from "../../../shared/ui/Slider";
import { Toggle } from "../../../shared/ui/Toggle";
import {
    GREETING_DEFAULTS,
    OPACITY_RANGE,
    useGreetingStore,
    type GreetingSettings as Settings,
    type GreetingStyle,
} from "../model/greeting.store";
import styles from "./GreetingSettings.module.css";

const STYLES: readonly { value: GreetingStyle; label: string }[] = [
    { value: "friendly", label: "Friendly" },
    { value: "formal", label: "Formal" },
    { value: "pirate", label: "Pirate" },
];
const dot = artwork("Dot");

function validate(this: void, values: Readonly<Settings>): readonly FormIssue[] {
    if (values.opacity < OPACITY_RANGE.min || values.opacity > OPACITY_RANGE.max) {
        return [{ path: ["opacity"], message: "Opacity is outside the slider range." }];
    }
    return [];
}

export function GreetingSettings() {
    const greeting = useGreetingStore();
    const form = useForm<Settings>({
        defaultValues: GREETING_DEFAULTS,
        values: greeting,
        commit: greeting.updateSettings,
        validate,
    });
    const opacity = form.register("opacity");
    const level = opacity.value;
    const percent = computed(() => "Opacity · " + level.value + "%");
    const status = computed(() => form.issues.value[0]?.message ?? (greeting.showHud ? "HUD visible" : "HUD hidden"));
    const accent = computed(() => (greeting.showHud ? "#efbf68" : "#a7bdd3"));

    function reset() {
        const result = greeting.resetHud();
        if (result.ok) form.revert();
        else {
            form.clearFormErrors();
            form.setFormError({ message: result.reason });
        }
    }

    return (
        <Form form={form}>
            {() => (
                <div className={styles.page}>
                    <div className={styles.header}>
                        <Glyph name="Gear" className={styles.icon} />
                        <span className={styles.title} value="Greeting panel" />
                        <Button className={styles.reset} label="Reset panel" onClick={reset} />
                    </div>
                    <div className={styles.body}>
                        <div className={styles.fields}>
                            <span className={styles.label} value="Greeting" />
                            <Choice {...form.register("style")} options={STYLES} />
                            <span className={styles.label} value="Show panel" />
                            <Toggle {...form.register("showHud")} />
                            <span className={styles.label} value={percent} />
                            <Slider
                                {...opacity}
                                label="Opacity"
                                min={OPACITY_RANGE.min}
                                max={OPACITY_RANGE.max}
                                step={5}
                            />
                        </div>
                    </div>
                    <div className={styles.footer} cssVars={{ "--status-color": accent }}>
                        <image className={styles.dot} src={dot} nativePixelSnap={false} />
                        <span className={styles.status} value={status} />
                    </div>
                </div>
            )}
        </Form>
    );
}
```

`form.register("opacity")` gives the label and slider the same live value. A drag updates the percentage without reconstructing the grid. The footer reads the committed setting, while validation or save errors take priority over its normal message. **Reset panel** also restores the HUD position through the existing store action.

### Add another setting

For a fourth setting, add its value and default to the store, then append a label and its registered control inside `.fields`. Grid creates the next row automatically. On a narrow page the same pair gets two rows. For an optional setting, add or remove the pair together. Removing just the label shifts every following control into the wrong column.

Keep section headings and full-width help outside the grid. For several sections, give each section its own `.fields` grid with the same label width. A long description can wrap independently without changing the height of every field.

### Check the layout

- Build the addon and open **Settings**. The first choice, switch and slider should start at the same horizontal position.
- Select **Pirate**, turn off **Show panel** and move **Opacity** to 65%. The footer should say **HUD hidden** and the percentage should read **65%**.
- To try a narrow window in the starter, temporarily change the `.window` width in [AppWindow.module.css](../templates/addon/src/app/layout/AppWindow.module.css) from `460px` to `320px`, then rebuild and reload. All three labels should sit above their controls. The query measures the page inside the window border.
- Restore the original width. Click **Reset panel** to restore the friendly greeting, visible HUD, default position and 100% opacity.

Continue with [animation](animation.md) to add feedback to this page.

## A stylesheet

Kumi compiles CSS and Sass modules under `src/` into typed classes. The example uses a relative import. The starter also accepts `@/modules/greeting/widgets/GreetingSettings.module.css` and the generated alias `@kumi/styles/modules/greeting/widgets/GreetingSettings`. Run `npm run check` or `npm run build` after changing the stylesheet to refresh its declarations.

The starter enables the CSS property rule in ESLint. For an existing project, include `css` in VS Code's `eslint.validate` and use `eslint.run` set to `onType`. The rule checks property names as you type. Use `npm run check` for Sass, resolved values, tokens and constraints across declarations. The [starter tsconfig](../templates/addon/tsconfig.json) shows the required `rootDirs`, `allowArbitraryExtensions` and style aliases.

Pass multiple classes as an array, such as `className={[styles.base, styles.compact]}`. For conditional classes, `clsx` from `@kumi/core` flattens nested arrays and ignores empty strings, booleans and nullish values. Later base declarations win, followed by inline styles. For state rules, more matching conditions take precedence. At equal specificity, disabled rules win, then the later rule wins.

## Anchoring a HUD

The dot in the footer uses `-kumi-anchor: left 16px 0`. It sits outside the flex flow. The footer reserves 32 px of left padding so the status text never covers the dot. Use `position: absolute` with `inset` instead when a region should stretch between edges.

| Left | Center | Right |
| --- | --- | --- |
| `top-left` | `top` | `top-right` |
| `left` | `center` | `right` |
| `bottom-left` | `bottom` | `bottom-right` |

Offsets use CSS coordinates. Positive X moves right and positive Y moves down. Use two pixel lengths, or omit both to align the points exactly. Zero needs no unit. For example, `-kumi-anchor: top-right -8px 6px` places a badge 8 units inside the right edge and 6 below the top. Kumi converts Y to native coordinates.

This optional component belongs to the [target HUD](../README.md#target-health-hud). It takes its position from a settings model. Pass refs or computed values to move it while it is visible. The same class can serve several instances with different offsets.

**`src/modules/target/ui/TargetBadge.module.css`**

```css
.badge {
    -kumi-anchor: var(--badge-point, center) var(--badge-x, 0px) var(--badge-y, 120px);
    width: 96px;
    height: 24px;
}
```

**`src/modules/target/ui/TargetBadge.tsx`**

```tsx
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "./TargetBadge.module.css";

interface BadgeProps {
    readonly point: ReadonlyRef<"center" | "top" | "bottom">;
    readonly x: ReadonlyRef<number>;
    readonly y: ReadonlyRef<number>;
}

export function TargetBadge({ point, x, y }: BadgeProps) {
    const left = computed(() => x.value + "px");
    const top = computed(() => y.value + "px");
    return (
        <div
            className={styles.badge}
            cssVars={{
                "--badge-point": point,
                "--badge-x": left,
                "--badge-y": top,
            }}
        >
            <span>Target</span>
        </div>
    );
}
```

Use a token default or an inline fallback for every variable. Place the rule on the element's base class. The compiler rejects competing insets, transforms and margins in the same rule. A JSX `anchor` takes precedence for native placement, including secure input and client-controlled geometry. Its Y axis points up.

## Images

The [starter Glyph](../templates/addon/src/shared/ui/Glyph.tsx) resolves `Gear` through the same [artwork helper](../templates/addon/src/shared/api/native-art.ts) as the footer dot. It also shows how to import `close.png` from source. Kumi converts an imported PNG into a WoW texture during the build. The `Assets/` folder is copied as supplied.

Use `textureCompression: ["src/art/**/*.png"]` in `kumi.config.ts` to optimize matching PNG imports of at least 65,536 pixels in dev and release. For up to 256 distinct RGB colors, `--target forever` writes lossless TGA because some indexed BLP2 effects appear as green rectangles on that client. Retail can use indexed BLP2. Larger palettes use lossy BC1 or BC3 on both clients, retaining image dimensions and flipbook cells. Leave masks and text outside these patterns when exact pixels matter. Omit the option for the default lossless TGA output.

Use an imported image with known dimensions for `object-fit: cover` or `contain`. Position the artwork with keywords or percentages. Cover crops the usable texture coordinates, including padded assets. Contain fits within a flow cell or a standalone centered or full-parent box. Put custom native anchors on the containing frame.

Up to eight background images paint from front to back in declaration order. The bottom image accepts `background-size` and `background-position` for local TGA files in Assets. Overlays fill the box. Use one background image for state changes. Blend modes on image and texture elements are normal, plus-lighter and multiply. Grayscale is a native on/off switch. Mirror accepts x, y or both. Explicit texture coordinates take precedence.

## Gradients and image masks

The header fades from the theme's `--color-header` to transparent. This affects the background only. Setting opacity on the header itself would also fade its children.

A live background gradient takes two endpoint colors and one of four directions: `to right`, `to left`, `to top` or `to bottom` (the default). The equivalent angles are 90°, 270°, 0° and 180°. Stops accept hex, RGBA, black, white and transparent. A color stop can use a CSS variable. Use hex values for live overrides via `cssVars`.

Apply `mask-image` to an `image` or `texture`, or to a frame with a CSS background image. The mask spans the texture and uses its source alpha. Text, child elements, the solid background color and the frame border retain their own paint. Local mask textures in `Assets/` are packaged with the addon. You can also use a full in-game texture path.

For literal stops, Kumi also packages angled and multi-stop linear gradients and radial gradients as TGA textures under `KumiGenerated`. Stops support optional percentages from 0% to 100%. Identical images share a file across modules. Angles and radial coordinates refer to the normalized texture, which stretches with the box. Use a two-endpoint cardinal gradient for live theme variables.

Gradient masks use the same static gradient syntax. `clip-path` accepts a percentage circle with optional center, polygon or inset. It shares the texture mask slot with `mask-image`. These masks are fixed at mount and leave hit testing and child clipping unchanged.

## Scrolling

Give a frame with `overflow: scroll` a bounded height through its styles or its parent layout. The default scrollbar-free viewport follows the CSS box width, and Kumi sizes the child to fit the content vertically. The mouse wheel scrolls when the content exceeds the viewport height.

Set `smoothScroll: true` in the starter theme (`AppTheme`) to animate the wheel in default CSS scroll boxes and JSX `scrollview` elements. Reduce Motion applies wheel changes immediately.

## Responsive lengths

The builder checks units in `calc()`, `min()`, `max()` and `clamp()` for sizes, size limits, flex basis and insets. It folds constant arithmetic and emits typed operations for percentages and live operands. Lua never parses these expressions.

Use `width: clamp(120px, 40% - 8px, 260px)` for a fluid control with fixed limits. Add and subtract compatible lengths with spaces around the operator. Multiply a length by a number or divide by a nonzero constant. Give variables a typed default in tokens or an inline fallback. A variable keeps the unit of its default. For example, change `--row-size` with another pixel length. Percentage insets resolve against width for the two horizontal edges and height for the two vertical edges. The native host shares a size observation between siblings and releases it with the last user. Borrowed slots retain their stricter ownership and positioning rules.

For a centered overlay use `position: absolute; inset: 0; margin: auto`. The builder recognizes the equivalent static pattern `position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%)` in a single rule. Both use a native center point. Other transforms require an explicit animation or texture property.

## Flex sizing

Use `width: 24px; aspect-ratio: 1` for square icons, or `width: 100%; aspect-ratio: 16 / 9` for a preview. Leave the derived dimension automatic. The solver uses the final width to derive a preferred height, or an explicit pixel height to derive width. Two explicit dimensions take priority. Flexible items still participate in shrinking, so use `flex-shrink: 0` for fixed slots.

`row-reverse` starts at the right and `column-reverse` starts at the bottom. Use signed integer `order` values to place children before or after their peers in Flex or Grid. Equal values preserve source order. The logical tree and native identities stay in source order. The stock button rail adapter returns source order too. Apply the adapter's `reversed` flag using the corresponding flex direction.

Use `flex: 1` for equal shares of the available space. It expands to `1 1 0%`. Use `flex: auto` to start from measured content, `flex: none` for a fixed control or `flex: 0 1 120px` for a control that can shrink. The builder expands these declarations into the existing longhand fields.

`flex-flow: row wrap` wraps controls onto new rows. In a container with spare height, `align-content` distributes the rows and `align-items` aligns the controls within each row. Use `gap: 8px 12px` for 8 pixels between rows and 12 between columns in either layout. One value sets both gaps.

## Grid tracks and placement

The grid reserves explicitly positioned rectangles first, then places children with a fixed row. Remaining children fill free cells in source order. A span that cannot fit starts on the next row. Absolutely positioned children and children with `display: none` take no cells. The default grid has one automatic column.

- Use `px` for a fixed track, `auto` for measured content and `fr` to share remaining space after gaps. A bare `1fr` respects the content minimum. Use `minmax(0, 1fr)` to allow a long label to shrink, or `minmax(80px, 1fr)` to set a floor.
- `repeat(N, pattern)` accepts a positive integer and one or more tracks. Templates expand to at most 1,024 tracks per axis. Nested repeats and percentage tracks are unsupported. For responsive columns, use a single track such as `repeat(auto-fit, minmax(156px, 1fr))`.
- `justify-items` aligns horizontally and `align-items` vertically. Both default to `stretch` and accept `start`, `center` and `end`.
- `place-items: center stretch` sets vertical alignment first and horizontal alignment second. Override these per child with `align-self`, `justify-self` or `place-self`. Use `align-content` and `justify-content` to distribute spare space around the tracks.
- `grid-auto-rows` controls rows beyond the explicit template. It defaults to `auto`. A list such as `32px 18px` repeats in order.
- `grid-column` and `grid-row` accept `auto`, `span 2`, a positive start line or a pair such as `1 / 3`, `2 / span 2` or `span 2 / 4`. End lines are exclusive. Start lines and spans are bounded by 1,024 tracks. Use positive lines or assign a child to a rectangle declared in `grid-template-areas` with `grid-area`.

For example, use `grid-template-columns: repeat(3, minmax(0, 1fr))` with `grid-auto-rows: 32px` to keep the last row of an icon grid the same height as the others. Static templates are parsed at build time. A CSS variable or breakpoint can replace a whole template. A changed variable produces a new plan local to the resolved style.

### Named areas

Use `grid-template-areas: "title reset" "body body" "status status"` for a page with two columns, then assign each child its corresponding `grid-area`. Use a quoted string per row and dots for empty cells. Repeat the same name to span a rectangle. The compiler rejects mismatched row lengths and nonrectangular areas. It stores one map per parent template so the same child can move to a different area rectangle under a breakpoint. Unmatched names use automatic placement. Prefer either named areas or numeric line placement per item.

## Responsive panels

Give a frame, button or scroll view a definite width or let its parent stretch it. Descendants can query its width without a breakpoint table.

The nearest matching ancestor supplies the measured frame width. Omit the name to use the nearest inline-size container. One inclusive min-width or max-width in pixels is supported per rule. Missing containers leave the base style in effect. Siblings share the measurement and each threshold. Keep the container width independent of its children.

Use one repeated column definition with a positive pixel minimum and a positive fraction for uniform, automatically placed cells. Gaps count towards the required space. `auto-fill` reserves empty columns and `auto-fit` collapses them. With indefinite width the grid starts at one track. Use explicit templates for named areas, spans and explicit placement.

### Breakpoints

Use a container query for the available width inside a window. For project-wide breakpoints, the builder reads the `:export` map in `src/shared/styles/breakpoints.tokens.scss`. Export pixel thresholds as numbers and reuse the corresponding Sass lengths in `@media` rules.

## Tokens

The starter defines its palette in [tokens.css](../templates/addon/src/shared/styles/tokens.css). Use `var(--color-text)` to read a token. The settings footer overrides `--status-color` locally through `cssVars`. Its descendants inherit the value and the dot supplies a hex fallback. A variable needs a token default or an inline fallback with the right unit.

The [app theme](../templates/addon/src/app/theme.ts) sets shared fonts and range artwork.

## States

`:hover`, `:active`, `:focus`, `:disabled` and `:checked` switch precompiled paint without recomputing layout. Use them for `color`, `background-color`, `border-color`, `opacity` and `background-image`. See the [headless checkbox](components.md#style-a-headless-checkbox).

## Composing classes and colors

Use `composes: panel` in a plain local class or import a class by relative module path. The builder expands declarations, state rules and queries before compiling the target class. Local declarations win. Unknown names and cycles fail the build.

Literal HSL, OKLCH and two-color sRGB mixes become hex colors at build time. Out-of-gamut channels clip to sRGB. For dynamic mixes use hex theme variables and a single mix level. The runtime shares the result per expression and variable environment, including transparent operands. Set `currentColor` on a border, shadow or background to follow the local text color or its inherited value.

## Parts and local paint

An owner class can style a named child through `.switch::part(track)` and `.switch::part(track):state(on)`. Attach `className={styles.switch}` to the owner and `part="track" cssStates={{ on: checked }}`
to its existing texture. The closest part map supplies defaults. The child's own class and
inline styles take precedence. Flags accept boolean bindings and only change paint. Custom
combinations are cached on first use. Put states on the part itself.

On a frame or button, each `::before` or `::after` creates one noninteractive texture
in the artwork or overlay layer. Use absolute offsets, dimensions, opacity and one
background color or image. No generated text, new frames or layout items are involved.

## Native typography

Declare each local TTF or OTF weight (400, 600, 700) once per module. Family, line height
and outline (`none`, `outline`, `thick`) inherit. An explicit font template takes precedence.
Line height sets nonnegative extra spacing in pixels or as a multiple of the font size.
Line clamp limits measured and painted lines on the text element itself. Native truncation
depends on the client and font.

## Box decorations

The default CSS registry accepts integer `border-radius` values from 0 to 70 px, including live CSS variables. The builder supplies the masks for these radii under `KumiGenerated/Rounded` and shares identical slices across styles. A fixed radius on its own packs one fill and one matching stroke so another class can supply the border. On plain solid controls with a uniform 1px border the generated fill and stroke use the same logical radius at every UI scale. Images and independent edges keep the device-pixel renderer. A custom `radii` registry can restrict or extend the range.

Decorations add no layout space and no input frames. Square outlines support live thickness, offset and tint. The builder bakes rounded outlines, an outer shadow (x, y, optional blur and spread, color) and per-corner masks into stretchable slices. The shadow uses a distance falloff and a transparent interior. These shapes use build-time geometry and live color. Use fixed pixel radii in top-left, top-right, bottom-right, bottom-left order or set individual corners. Per-corner strokes require a uniform border. A border image uses one integer slice for all sides and stretches across the frame. Use a transparent center in the source.

Square fills and `1px` borders use solid paint across the whole box. For wider square borders, the rectangular clip applies to the border bands alone. An authored `mask-image` still applies to the background image.

A uniform `1px` border on an unprotected frame uses a one-device-pixel outline when both caps fit. The builder includes scaled variants up to twice the declared radius, capped at 70. Other scales fall back to masked edges. Color changes reuse the same geometry. For custom artwork or a larger radius registry, provide `AppTheme.rounded` with `createRoundedTextures`. This overrides the generated resolver.

## Native motion

See [CSS transitions and keyframes](animation.md#css-transitions-and-keyframes) for timing, visibility and supported tracks.

## What you can use

| Group | Properties |
| --- | --- |
| Box | `width`, `height`, `min-width`, `max-width`, `min-height`, `max-height`, `aspect-ratio`, `margin`, `padding`, `opacity`, `z-index` |
| Position | [`-kumi-anchor`](#anchoring-a-hud), `position: absolute`, `inset`, `top`, `right`, `bottom`, `left` |
| Shared layout | `gap`, `row-gap`, `column-gap`, `justify-content`, `align-content`, `align-items`, `align-self`, `order` |
| Flex layout | `display: flex`, `flex-flow`, `flex-direction`, `flex-wrap`, `flex`, `flex-grow`, `flex-shrink`, `flex-basis` |
| Grid layout | `display: grid`, `grid-template-columns`, `grid-template-rows`, `grid-template-areas`, `grid-area`, `grid-auto-rows`, `grid-column`, `grid-row`, `justify-items`, `justify-self`, `place-items`, `place-self` |
| Paint | `background-color`, `background-image`, `mask-image`, `clip-path`, `color` |
| Border | `border`, `border-width`, `border-color`, `border-<side>`, `border-<side>-width`, `border-<side>-color`, `border: none`, `border-radius` |
| Text | `font-size`, `font-weight` (400, 600, 700), `text-align`, `text-transform`, `text-overflow`, `white-space`, `text-shadow` |
| Typography | `@font-face`, `font-family`, `line-height`, `line-clamp`, `text-outline` |
| Surfaces | `box-shadow`, `border-image`, `outline`, `outline-offset`, `background-size`, `background-position` |
| Images | `object-fit`, `object-position`, `mix-blend-mode`, `filter`, `-kumi-tint`, `-kumi-mirror` |
| Motion | `transition`, `animation`, `@keyframes` |
| Other | `overflow`, `columns`, `composes`, `container-type`, `container-name`, `@container` |

Use `%` for `width`, `height`, `min-width`, `max-width`, `min-height`, `max-height`, and `flex-basis`. Flow items use the parent content box. A grid item uses its grid area, and a flex basis uses the container's main axis. Absolutely positioned regions and view roots use the native containing frame's readable dimensions and update when that frame resizes.

Use `width: fit-content` for a control that sizes to its label and padding. It respects `min-width`, `max-width` and the space its layout provides. `min-content` uses the minimum content width and `max-content` uses the unwrapped content width. Secure buttons use explicit anchors and sizes.
