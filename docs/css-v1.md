# Native CSS

The host compiles local CSS and SCSS classes through `builder/css-v1.mjs`. In JSX, pass a compiled class to `className`. An array combines compiled classes and string names in order. The final `style` prop can supply live values. The mounted node exposes the combined names to selectors.

```tsx
<div className={styles.panel}>
    <span className={styles.caption}>{title}</span>
</div>
```

## Layout and paint

Flex and grid accept margin shorthand and sides, four min/max constraints, and existing track settings. Absolute children use parent inset offsets outside the normal flow. Opposite insets stretch an auto-sized axis. When an axis has a definite size, its leading inset takes precedence. The native `anchor` prop takes precedence over CSS positioning.

Borders use pixel widths and colors for the entire box or individual sides. Border widths are part of the content inset alongside padding. The outer frame retains its selected size. The client paints each edge inside the box and applies the host's registered rounded mask. Background images take a local client texture path or a Blizzard atlas. Pass the existing rounded-texture registry as `rounded` in the native mount options. A radius on its own can be read by a custom native paint factory. CSS creates a mask when it owns a border or background on that element, including a background that appears in a state.

`display: none` hides the node and excludes it from flow. A live display token updates the existing node. `overflow: hidden` clips native descendants. A scrolling box mounts a native scroll area with independently measured content. Overflow is fixed at mount. A keyed update that changes it returns a failure and preserves the current branch.

## Typography

Color, font size and weight, alignment, case, and shadow follow the logical JSX tree, including portals. A local value takes precedence over the inherited value. Host typography resolves font files by weight and supplies locale-aware case transforms. Color changes update existing text regions. Metrics changes invalidate the owning layout.

Use `white-space: nowrap` with `text-overflow: ellipsis` for a readable single-line label at a given width. The renderer measures the full readable text and truncates on UTF-8 boundaries. The native client clips its own formatted strings. Secret text goes directly to the native region, without case conversion or measurement.

## Variables

`var(--token)` works in CSS declarations and typed shorthands. Numeric declarations also accept `calc(var(--token) ± number)` in the property's unit. The compiler validates fallback values and records typed token recipes for live overrides. A missing override uses the compiled fallback. An invalid live override reports a failure and preserves the last valid binding. A valid paint-only override updates the existing paint region without measuring geometry.

[State styles](style-states.md) describe the paint-only pseudo-classes. Run `node --test builder/css-v1.test.mjs` and the `css-*.ts` Lua fixtures for the language and native layout contracts.

A single-value padding token compiles to a numeric fallback. A live override can supply one to four padding values, which the existing layout reads as a CSS shorthand.
