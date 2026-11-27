# Style native views with SCSS

The npm starter compiles `.module.scss` files under `src/` and writes typed classes to `build/styles/`. Import the class table in TSX through `@kumi/styles/` using the file's path relative to `src/`, without `.module.scss`. [Styled component walkthrough](examples.md#create-a-reactive-ui-component) In JSX, pass a compiled class to `className`. An array combines compiled classes and string names in order. The final `style` prop can supply live values. The mounted node exposes the combined names to selectors.

```tsx
<div className={styles.panel}>
    <span className={styles.caption}>{title}</span>
</div>
```

## Layout and paint

Flex and grid accept margin shorthand and sides, four min/max constraints, and existing track settings. Absolute children use parent inset offsets outside the normal flow. Opposite insets stretch an auto-sized axis. When an axis has a definite size, its leading inset takes precedence. The native `anchor` prop takes precedence over CSS positioning.

### CSS flow

Pass `cssFlow: true` in the native mount options to enable normal flow and CSS positioning for a native view.

- `display: block` is the default for a frame. Its children stack top to bottom, fill its content width and give it its height. Touching sibling margins collapse. Block children keep their size: they neither grow into free space nor shrink.
- `display: inline` is the default for text, and `inline-block` for buttons, checkboxes, ranges, listboxes, edit boxes, images and status bars. A run of inline-level children shares wrapping line boxes, bottoms aligned.
- `display: flex` and `grid` work as before. `flex-wrap: wrap` breaks a row into lines, stacked with `row-gap`.
- In a column, a flex item's `min-height` is `auto`, as in CSS: a `flex: 1` item does not shrink below its height, or below its content if it is a container, and the column counts it. Set `min-height: 0` to let it shrink. Text and other leaves without a height have no automatic minimum. A row's `min-width: auto` is not implemented yet.
- Every container takes `padding`. Width, height and flex basis accept a percentage of the parent's content box.
- `position: static` is the default. `relative` shifts the laid-out box by its insets and leaves its neighbors in place. `absolute` leaves the flow and is placed by its insets in its parent's box: the parent is the containing block.
- `inset` sets all four insets. `margin: auto` on an axis with both insets centers an absolute box between them at its own size, as `inset: 0; margin: auto` does in a browser with a sized box: `top: 8px; left: 0; right: 0; margin: 0 auto` is a box centered at the top. This is how a view places a box by hand instead of a native `anchor`. An absolute box keeps its children's placement like an anchored one: it gets no default display.
- The view root is a block at its parent's top-left corner, as wide as its parent.
- `anchor` stays the explicit native escape hatch. An anchored element leaves the flow and keeps its hand placement.

Without `cssFlow`, only flex and grid lay children out, and an element without `anchor` is centered on its parent.

A keyed `div` or plain `button` can use `directKeyedLayout` to participate directly in the parent flow. For a fixed `position: absolute; inset: 0` keyed `div`, the renderer attaches it directly and sizes its layout to the containing block on both axes. Updating `shown` on that independent layout toggles visibility without measuring its contents again. Protected buttons, explicit anchors, and styles with live layout variants keep the standard row host.

Borders use pixel widths and colors for the entire box or individual sides. Border widths are part of the content inset alongside padding. The outer frame retains its selected size. The client paints each edge inside the box and applies the host's registered rounded mask. Background images take a local client texture path or a Blizzard atlas. Pass the existing rounded-texture registry as `rounded` in the native mount options. A radius on its own can be read by a custom native paint factory. A fixed solid rounded background with exact artwork uses one sliced texture. The renderer uses the rounded mask for background images and for borders that need clipping.

For native CSS border paint, `1px` draws one physical display pixel; wider strokes round to a whole number of physical pixels. The authored widths still define content insets in layout units. The renderer measures the current display and effective frame scale, and recalculates border paint on `UI_SCALE_CHANGED` and `DISPLAY_SIZE_CHANGED`. When you supply pre-painted borders through `nativeRoundedArt` or hand-position a protected frame, the addon owns its art thickness and pixel alignment.

A fixed, solid border with a width of `1px` on all sides can use a single native sliced texture. The art registry's `resolveBorderOutline` supplies a one-texel stroke at the requested physical radius. The renderer sets the texture to display-pixel scale and lets the client snap the four edges. Its parent anchors follow moves and resizes, and color changes only tint the texture. The renderer keeps its bands and mask for mixed widths or colors, protected owners, unsupported texture APIs, missing artwork and boxes that are too small to fit the sliced corners.

Compiled fixed borders can also use a baked inner corner cutout on the band-and-mask path. The host can provide it with `resolveBorderCorner` on its rounded-texture registry. The renderer reuses four straight physical-pixel bands and four mirrored corner regions. It keeps the registered outer mask and falls back to native strips if the art is unavailable.

`display: none` hides the node and excludes it from flow. A live display token updates the existing node. `overflow: hidden` clips native descendants. A scrolling box mounts a native scroll area with independently measured content. Overflow is fixed at mount. A keyed update that changes it returns a failure and preserves the current branch.

## Typography

Color, font size and weight, alignment, case, and shadow follow the logical JSX tree, including portals. A local value takes precedence over the inherited value. Host typography resolves font files by weight and supplies locale-aware case transforms. Color changes update existing text regions. Metrics changes invalidate the owning layout.

Use `white-space: nowrap` with `text-overflow: ellipsis` for a readable single-line label at a given width. The renderer measures the full readable text and truncates on UTF-8 boundaries. The native client clips its own formatted strings. Secret text goes directly to the native region, without case conversion or measurement.

## Variables

`var(--token)` works in CSS declarations and typed shorthands. Numeric declarations also accept `calc(var(--token) ± number)` in the property's unit. The compiler validates fallback values and records typed token recipes for live overrides. A missing override uses the compiled fallback. An invalid live override reports a failure and preserves the last valid binding. A valid paint-only override updates the existing paint region without measuring geometry.

[State styles](style-states.md) describe the paint-only pseudo-classes. Run `node --test builder/css-v1.test.mjs` and the `css-*.ts` Lua fixtures for the language and native layout contracts.

A single-value padding token compiles to a numeric fallback. A live override can supply one to four padding values, which the existing layout reads as a CSS shorthand.

## Media queries

The host defines named Sass breakpoints and exports their numeric values from the same variables. Use the names in TypeScript through `createMediaHooks(breakpoints)`. The resulting `useMediaQuery({ maxWidth: "narrow" })`, `useMediaQuery({ minWidth: "narrow" })` and `useMediaQuery({ reducedMotion: true })` return scope-owned boolean refs. `useBreakpoint()` returns a ref to the highest reached breakpoint name. The `base` tier starts at 0. Both width comparisons include equality.

`mountNative` takes the shared breakpoint table, the host's reactive Reduce motion setting and the scoped event API in its `media` options. Descendants use the nearest native flex, grid or scroll container. The fallback is `UIParent`. Breakpoint pixels are container layout units after UI scale. The observer reads width at mount and responds to `OnSizeChanged` and `UI_SCALE_CHANGED`.

The compiler resolves `min-width` and `max-width` to named conditions in the generated style. It also accepts `prefers-reduced-motion: reduce`. Each block contains plain local classes and declarations for reactive geometry, display, opacity, text color or background color. Native styles reject unknown media conditions and declarations that require changing the mounted structure. Active variants override the base style in source order.

Kumi installs an observer once the first hook or media style uses a container and releases it when the last scope closes. The observer compares width with sorted thresholds and updates only the crossed conditions. Media queries schedule zero work while the container and host setting are idle. [Resize budget](element-nodes.md#media-resize-budget)
