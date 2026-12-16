# Styling

Kumi compiles `.module.css` and `.module.scss` files under `src` into typed classes. The compiler turns the supported declarations into frame sizes, anchors, colors and textures.

The `kumiRules` ESLint preset checks property names while you edit `src/**/*.module.css`. The starter enables CSS in the VS Code ESLint extension. In an existing project, include `"css"` in `eslint.validate` and use `"eslint.run": "onType"`. The rule `kumi-css/supported-property` points at the declaration and accounts for states, parts, decorations, media and container queries, keyframes and transition channels. Use `kumi check` for Sass, resolved values, tokens and constraints across declarations.

For an addon-owned visual attached to a native nameplate, set `nativeRelativeLayout` on the JSX frame that owns the visual subtree. Give the root and any size-dependent children explicit dimensions, and keep borrowed native regions outside the subtree. Kumi uses those dimensions and native relative anchors without measuring restricted frame geometry. The native client controls protected frames and may reject a write.

```tsx
<div className={styles.plateSlot} nativeRelativeLayout ref={bindSlot}>
    <NameplateVisual />
</div>
```

## A stylesheet

```css
/* src/modules/greeting/ui/Greeting.module.css */
.card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    background-color: var(--color-panel);
    border: 1px solid var(--color-line);
    border-radius: 8px;
}

.card:hover { border-color: var(--color-gold); }
```

```tsx
import styles from "./Greeting.module.css";

<div className={styles.card} />
<div className={[styles.card, styles.compact]} />   // several classes, later ones win
```

Use `clsx` from `@kumi/core` to compose conditional classes:

```tsx
import { clsx } from "@kumi/core";

<div className={clsx(styles.card, compact && styles.compact, props.className)} />
```

`clsx` keeps generated style objects and ordinary class-name strings in argument order. It flattens nested arrays and skips empty strings, booleans, `null` and `undefined`. On the native host, the generated style objects carry paint and layout declarations. Later classes override earlier base declarations, followed by inline `style`. For matching state rules, more conditions take precedence. At equal specificity, `:disabled` takes precedence, then the later rule wins.

Import `.module.css` and `.module.scss` files by their relative path or the starter's `@/` alias. `kumi init` includes the TypeScript configuration and generates declarations for the starter styles. `npm run check` and `npm run build` refresh them after stylesheets change. The `@kumi/styles/<path under src>` alias also resolves the compiled module without its suffix.

For an existing project's `tsconfig.json`, enable `allowArbitraryExtensions` and add `./src` and `./build/style-types` to `rootDirs`. To use the `@/` alias for styles, map `@/*.module.css` to `./build/style-types/*.module.d.css.ts` and `@/*.module.scss` to `./build/style-types/*.module.d.scss.ts` in `paths`. Put these entries before the general `@/*` mapping.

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

```css
.button {
    width: fit-content;
    min-width: 72px;
    max-width: 220px;
    padding: 0 10px;
}
```

Border radii use textures shipped in `Assets/Art`; the allowed radii are 0–9, 11 and 12 pixels. The compiler reports any other property, and any value it cannot draw, with the file and line.

Square fills and `1px` borders use solid paint across the whole box. For wider square borders, the rectangular clip applies to the border bands alone. An authored `mask-image` still applies to the background image.

On an unprotected frame, a uniform `1px` border with an explicit radius can use a host-provided outline that is one physical pixel thick. Its color can come from a CSS variable or a state. Hosts can pass `resolveBorderOutline` and `resolveBorderFill` to `createRoundedTextures` to seat the rounded fill, background image and outline on the same pixel grid. Background gradients and textures share a positive radius through a sliced mask unless the style supplies its own `mask-image`. An exact sliced fill from `resolveBorderFill` also supports CSS masks and solid fills for a positive integer radius, including radii without a legacy Round texture.

To opt a square border into physical-pixel rendering, declare `border-radius: 0` and supply outline art with a one-texel opaque perimeter and a transparent center. Kumi slices the outermost texel on each side. The square fill and background paint directly to the frame edges. When outline art is unavailable, square borders use solid bands.

## Anchoring a HUD

Use `-kumi-anchor: <point> [<x> <y>]` to align the same point on a region and its parent. The region sits outside the parent's flex or grid flow. Its children can still use either layout. To stretch between opposite edges, use `position: absolute` with `inset`.

| Left | Center | Right |
| --- | --- | --- |
| `top-left` | `top` | `top-right` |
| `left` | `center` | `right` |
| `bottom-left` | `bottom` | `bottom-right` |

Offsets use CSS coordinates. Positive X moves right and positive Y moves down. Use two pixel lengths, or omit both to align the points exactly. Zero needs no unit. For example, `-kumi-anchor: top-right -8px 6px` places a badge 8 units inside the right edge and 6 below the top. Kumi converts Y to native coordinates.

The following component takes its position from a settings model. Pass refs or computed values to move it while it is visible. The same class can serve several instances with different offsets.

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
import { derived } from "@kumi/core";
import type { ReadonlyRef } from "@kumi/state";
import styles from "./TargetBadge.module.css";

interface BadgeProps {
    point: ReadonlyRef<"center" | "top" | "bottom">;
    x: ReadonlyRef<number>;
    y: ReadonlyRef<number>;
}

export function TargetBadge({ point, x, y }: BadgeProps) {
    return (
        <div
            className={styles.badge}
            cssVars={{
                "--badge-point": point,
                "--badge-x": derived(() => x.value + "px"),
                "--badge-y": derived(() => y.value + "px"),
            }}
        >
            <span>Target</span>
        </div>
    );
}
```

Use a token default or an inline fallback for every variable. Place the rule on the element's base class. The compiler rejects competing insets, transforms and margins in the same rule. A JSX `anchor` takes precedence for native placement, including secure input and client-controlled geometry. Its Y axis points up.

## Responsive lengths

The builder checks units in `calc()`, `min()`, `max()` and `clamp()` for sizes, size limits, flex basis and insets. It folds constant arithmetic and emits typed operations for percentages and live operands. Lua never parses these expressions.

```css
.section {
    width: max(1px, 100% - 12px);
    height: calc(var(--row-size, 24px) * 2);
}
.rail {
    width: clamp(120px, 40% - 8px, 260px);
}
.marker {
    position: absolute;
    inset: 10% 5% 20% calc(10% + 2px);
}
```

Add and subtract compatible lengths with spaces around the operator. Multiply a length by a number or divide by a nonzero constant. Give variables a typed default in tokens or an inline fallback. A variable keeps the unit of its default. For example, change `--row-size` with another pixel length. Percentage insets resolve against width for the two horizontal edges and height for the two vertical edges. The native host shares a size observation between siblings and releases it with the last user. Borrowed slots retain their stricter ownership and positioning rules.

For a centered overlay use `position: absolute; inset: 0; margin: auto`. The builder recognizes the equivalent static pattern `position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%)` in a single rule. Both use a native center point. Other transforms require an explicit animation or texture property.

## Flex and spacing

Use `width: 24px; aspect-ratio: 1` for square icons, or `width: 100%; aspect-ratio: 16 / 9` for a preview. Leave the derived dimension automatic. The solver uses the final width to derive a preferred height, or an explicit pixel height to derive width. Two explicit dimensions take priority. Flexible items still participate in shrinking, so use `flex-shrink: 0` for fixed slots.

`row-reverse` starts at the right and `column-reverse` starts at the bottom. Use signed integer `order` values to place children before or after their peers in Flex or Grid. Equal values preserve source order. The logical tree and native identities stay in source order. The stock button rail adapter returns source order too. Apply the adapter's `reversed` flag using the corresponding flex direction.

Use `flex: 1` for equal shares of the available space. It expands to `1 1 0%`. Use `flex: auto` to start from measured content, `flex: none` for a fixed control or `flex: 0 1 120px` for a control that can shrink. The builder expands these declarations into the existing longhand fields.

`flex-flow: row wrap` wraps controls onto new rows. In a container with spare height, `align-content` distributes the rows and `align-items` aligns the controls within each row. Use `gap: 8px 12px` for 8 pixels between rows and 12 between columns in either layout. One value sets both gaps.

## Grid layout

Use flex for a single row or column of controls. Use grid when labels and controls need to align across several rows. This example places a heading across both columns, followed by pairs of labels and fields.

```css
.formGrid {
    display: grid;
    grid-template-columns: 140px minmax(0, 1fr);
    grid-template-rows: auto repeat(2, 34px);
    gap: 8px 12px;
    align-items: center;
}
.formHeading {
    grid-column: span 2;
}
```

```tsx
<div className={styles.formGrid}>
    <Text className={styles.formHeading} value="Cast bar" />
    <Text value="Width" />
    <WidthControl />
    <Text value="Height" />
    <HeightControl />
</div>
```

The grid reserves explicitly positioned rectangles first, then places children with a fixed row. Remaining children fill free cells in source order. A span that cannot fit starts on the next row. Absolutely positioned children and children with `display: none` take no cells. The default grid has one automatic column.

- Use `px` for a fixed track, `auto` for measured content and `fr` to share remaining space after gaps. A bare `1fr` respects the content minimum. Use `minmax(0, 1fr)` to allow a long label to shrink, or `minmax(80px, 1fr)` to set a floor.
- `repeat(N, pattern)` accepts a positive integer and one or more tracks. Templates expand to at most 1,024 tracks per axis. Nested repeats and percentage tracks are unsupported. For responsive columns see the uniform collection example below.
- `justify-items` aligns horizontally and `align-items` vertically. Both default to `stretch` and accept `start`, `center` and `end`.
- `place-items: center stretch` sets vertical alignment first and horizontal alignment second. Override these per child with `align-self`, `justify-self` or `place-self`. Use `align-content` and `justify-content` to distribute spare space around the tracks.
- `grid-auto-rows` controls rows beyond the explicit template. It defaults to `auto`. A list such as `32px 18px` repeats in order.
- `grid-column` and `grid-row` accept `auto`, `span 2`, a positive start line or a pair such as `1 / 3`, `2 / span 2` or `span 2 / 4`. End lines are exclusive. Start lines and spans are bounded by 1,024 tracks. Use positive lines or assign a child to a rectangle declared in `grid-template-areas` with `grid-area`.

For example, use `grid-template-columns: repeat(3, minmax(0, 1fr))` with `grid-auto-rows: 32px` to keep the last row of an icon grid the same height as the others. Static templates are parsed at build time. A CSS variable or breakpoint can replace a whole template. A changed variable produces a new plan local to the resolved style.

### Named areas

```css
.flight {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr) 106px;
    grid-template-areas: "wing destination timer";
    gap: 8px;
}
.icon { grid-area: wing; }
.label { grid-area: destination; }
.time { grid-area: timer; }
```

Use a quoted string per row and dots for empty cells. Repeat the same name to span a rectangle. The compiler rejects mismatched row lengths and nonrectangular areas. It stores one map per parent template so the same child can move to a different area rectangle under a breakpoint. Unmatched names use automatic placement. Prefer either named areas or numeric line placement per item.

## Scrolling

Give a frame with `overflow: scroll` a bounded height through its styles or its parent layout. The default scrollbar-free viewport follows the CSS box width, and Kumi sizes the child to fit the content vertically. The mouse wheel scrolls when the content exceeds the viewport height.

Set `smoothScroll: true` in `AppTheme` or `NativeViewOptions` to animate the wheel in default CSS scroll boxes and JSX `scrollview` elements. Reduce Motion applies wheel changes immediately.

## Gradients and image masks

```css
.selectedRow {
    background-image: linear-gradient(to right, var(--color-highlight), transparent);
}

.heroArt {
    mask-image: linear-gradient(to right, transparent, black 43%);
}

.portraitArt {
    mask-image: url("Assets/Art/PortraitMask.tga");
}
```

A live background gradient takes two endpoint colors and one of four directions: `to right`, `to left`, `to top` or `to bottom` (the default). The equivalent angles are 90°, 270°, 0° and 180°. Stops accept hex, RGBA, black, white and transparent. A color stop can use a CSS variable. Use hex values for live overrides via `cssVars`.

Apply `mask-image` to an `image` or `texture`, or to a frame with a CSS background image. The mask spans the texture and uses its source alpha. Text, child elements, the solid background color and the frame border retain their own paint. Local mask textures in `Assets/` are packaged with the addon. You can also use a full in-game texture path.

For literal stops, Kumi also packages angled and multi-stop linear gradients and radial gradients as TGA textures under `KumiGenerated`. Stops support optional percentages from 0% to 100%. Identical images share a file across modules. Angles and radial coordinates refer to the normalized texture, which stretches with the box. Use a two-endpoint cardinal gradient for live theme variables.

```css
.flare { background-image: linear-gradient(45deg, transparent, #ffeeddaa 60%, transparent); }
.art { mask-image: radial-gradient(ellipse at 80% 60%, black 34%, transparent 88%); }
.avatar { clip-path: circle(50%); }
.diamond { clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
```

Gradient masks use the same static gradient syntax. `clip-path` accepts a percentage circle with optional center, polygon or inset. It shares the texture mask slot with `mask-image`. These masks are fixed at mount and leave hit testing and child clipping unchanged.

## States

`:hover`, `:active`, `:focus`, `:disabled` and `:checked` change `color`, `background-color`, `border-color`, `opacity` and `background-image`:

```css
.button:hover { background-color: var(--color-raised); }
.button:checked { border-color: var(--color-gold); }
.button:disabled { opacity: 0.55; }
```

Kumi switches between precompiled paints, so a hover costs no layout work.

## Tokens

Define shared CSS custom properties in `src/shared/styles/tokens.css`.

```css
:root {
    --color-gold: #efbf68;
    --color-focus: var(--color-gold);
    --space-panel: 12px;
}
```

Both module formats can reference these values with `var(--space-panel)` in supported CSS declarations. Kumi loads the defaults automatically for native views. Inline JSX color properties take the same references.

```tsx
<span style={{ color: "var(--color-focus, #efbf68)" }} value="Ready" />
```

Use `theme.theme` in the options passed to `startAddon` to override defaults across app views. Use the JSX `cssVars` prop to override variables for an element and its descendants. Sass imports and Sass variables are also supported in `.module.scss`.

## Composing classes and colors

Use `composes: panel` in a plain local class or import a class by relative module path. The builder expands declarations, state rules and queries before compiling the target class. Local declarations win. Unknown names and cycles fail the build.

```css
.summary {
    composes: panel from "./Panel.module.css";
    color: var(--color-ink);
    border-left: 2px solid currentColor;
    background-color: color-mix(in srgb, var(--color-accent) 6%, var(--color-surface));
}
.hint { color: oklch(78% 0.06 240); text-shadow: 1px 0 currentColor; }
```

Literal HSL, OKLCH and two-color sRGB mixes become hex colors at build time. Out-of-gamut channels clip to sRGB. For dynamic mixes use hex theme variables and a single mix level. The runtime shares the result per expression and variable environment, including transparent operands. Set `currentColor` on a border, shadow or background to follow the local text color or its inherited value.

## Image placement and layers

Use an imported image with known dimensions for `object-fit: cover` or `contain`. Position the artwork with keywords or percentages. Cover crops the usable texture coordinates, including padded assets. Contain fits within a flow cell or a standalone centered or full-parent box. Put custom native anchors on the containing frame.

```css
.hero { position: absolute; inset: 0; object-fit: cover; object-position: right 53%; }
.glow { mix-blend-mode: plus-lighter; -kumi-tint: var(--color-accent); }
.reflection { -kumi-mirror: x; filter: grayscale(100%); }
.panel {
    background-image: linear-gradient(transparent, #00000066), url("Assets/Art/Panel.tga");
    background-size: cover;
    background-position: center bottom;
}
```

Up to eight background images paint from front to back in declaration order. The bottom image accepts `background-size` and `background-position` for local TGA files in Assets. Overlays fill the box. Use one background image for state changes. Blend modes on image and texture elements are normal, plus-lighter and multiply. Grayscale is a native on/off switch. Mirror accepts x, y or both. Explicit texture coordinates take precedence.

## Native motion

```css
@keyframes pulse {
    from { opacity: 1; }
    to { opacity: 0.62; }
}
.combat { animation: pulse 1.1s ease-in-out infinite alternate; }
.rest { animation: flipbook(8 8 32) 1.8s infinite; }
.warning { transition: visibility 140ms ease-out; }
.option { transition: background-color 100ms linear, opacity 120ms ease-out; }
```

Local keyframes compile into native animation steps. Use the same properties at every
stop, including the endpoints. Supported tracks are opacity, uniform scale, two pixel
translate offsets and texture rotation in degrees. Start translation and rotation at
zero. Use `infinite` for repeat and `infinite alternate` for bounce. A flipbook takes
rows, columns and frame count on a texture containing the sheet. Use an ordinary
readable `shown` binding. The group stops with the owner and reuses the same group
when shown. Reduced motion keeps the first flipbook cell and skips playback.

Transitions accept independent timings for color, background-color, border-color,
opacity and visibility. Visibility fades when the mounted element's `shown` changes.
Keep the element mounted through exit. Flow releases space only at the end of exit.
This does not defer unmount or animate `display: none`. Reversals continue from
the current alpha. These transitions use the scope's frame queue.

## Parts and local paint

```css
.switch::part(track) { color: #8396ad; }
.switch::part(track):state(on) { color: #52d1bd; }
.summary::before { content: ""; left: 0; top: 4px; bottom: 4px; width: 2px; background-color: #52d1bd; }
```

Attach `className={styles.switch}` to the owner and `part="track" cssStates={{ on: checked }}`
to its existing texture. The closest part map supplies defaults. The child's own class and
inline styles take precedence. Flags accept boolean bindings and only change paint. Custom
combinations are cached on first use. Put states on the part itself.

On a frame or button, each `::before` or `::after` creates one noninteractive texture
in the artwork or overlay layer. Use absolute offsets, dimensions, opacity and one
background color or image. No generated text, new frames or layout items are involved.

## Native typography

```css
@font-face { font-family: "UI Sans"; src: url("Assets/Fonts/UI.ttf"); font-weight: 400; }
.label { font-family: "UI Sans"; line-height: 1.2; text-outline: outline; line-clamp: 2; }
```

Declare each local TTF or OTF weight (400, 600, 700) once per module. Family, line height
and outline (`none`, `outline`, `thick`) inherit. An explicit font template takes precedence.
Line height sets nonnegative extra spacing in pixels or as a multiple of the font size.
Line clamp limits measured and painted lines on the text element itself. Native truncation
depends on the client and font.

## Box decorations

```css
.heading { border-radius: 7px 7px 0 0; background-color: var(--color-field); }
.menu { box-shadow: 0 4px 10px #08070888; }
.edge { border-image: url("Assets/Art/Edge.tga") 6 stretch; }
.plate {
    outline: var(--line, 2px) solid var(--threat-color, #ee5555);
    outline-offset: calc(-1 * var(--line, 2px));
}
```

Decorations add no layout space and no input frames. Square outlines support live thickness, offset and tint. The builder bakes rounded outlines, an outer shadow (x, y, optional blur and spread, color) and per-corner masks into stretchable slices. The shadow uses a distance falloff and a transparent interior. These shapes use build-time geometry and live color. Use fixed pixel radii in top-left, top-right, bottom-right, bottom-left order or set individual corners. Per-corner strokes require a uniform border. A border image uses one integer slice for all sides and stretches across the frame. Use a transparent center in the source.

## Responsive panels

Give a frame, button or scroll view a definite width or let its parent stretch it. Descendants can query its width without a breakpoint table.

```css
.editor { container-type: inline-size; container-name: editor; }
.fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(156px, 1fr)); gap: 10px; }
@container editor (max-width: 560px) {
    .fields { column-gap: 4px; }
}
```

The nearest matching ancestor supplies the measured frame width. Omit the name to use the nearest inline-size container. One inclusive min-width or max-width in pixels is supported per rule. Missing containers leave the base style in effect. Siblings share the measurement and each threshold. Keep the container width independent of its children.

Use one repeated column definition with a positive pixel minimum and a positive fraction for uniform, automatically placed cells. Gaps count towards the required space. `auto-fill` reserves empty columns and `auto-fit` collapses them. With indefinite width the grid starts at one track. Use explicit templates for named areas, spans and explicit placement.

## Breakpoints

To change a layout when a window is narrow, put breakpoints in `src/shared/styles/breakpoints.tokens.scss`:

```scss
@use "sass:math";
$compact: 480px;
$export-breakpoints: true !default;
@if $export-breakpoints { :export { base: 0; compact: #{math.div($compact, 1px)}; } }
```

```scss
@use "../../../shared/styles/breakpoints.tokens" as breakpoints with ($export-breakpoints: false);

@media (max-width: breakpoints.$compact) {
    .body { padding: 12px 10px; }
}
```

## The theme

Textures for rounded corners, the UI font and the skin of range sliders are set once for the whole addon in `src/app/theme.ts` and passed to `startAddon(AppModule, { theme })`.

## Images

Import a PNG next to a component and use it as an `<image>`:

```tsx
import closeIcon from "../assets/close.png";

<image src={closeIcon} className={styles.icon} />
```

The build converts it to a WoW texture. Files in the project's `Assets/` folder are copied into the addon as they are; refer to them with their path inside the addon, as `src/shared/api/native-art.ts` does.
