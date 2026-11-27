# Styling

Style components with SCSS modules. Kumi compiles each `.module.scss` file under `src` into typed classes at build time. There is no CSS engine in the game: the compiler turns your rules into frame sizes, anchors, colors and textures.

## A stylesheet

```scss
// src/modules/greeting/ui/Greeting.module.scss
@use "../../../shared/styles/tokens" as *;

.card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    background-color: $panel;
    border: 1px solid $line;
    border-radius: 8px;
}

.card:hover { border-color: $gold; }
```

```tsx
import styles from "@kumi/styles/modules/greeting/ui/Greeting";

<div className={styles.card} />
<div className={[styles.card, styles.compact]} />   // several classes, later ones win
```

Import the compiled module from `@kumi/styles/<path under src>`, without `.module.scss`. Run `npm run check` once after you add a stylesheet so its types exist.

## What you can use

| Group | Properties |
| --- | --- |
| Box | `width`, `height`, `min-width`, `max-width`, `min-height`, `max-height`, `margin`, `padding`, `opacity`, `z-index` |
| Position | `position: absolute`, `inset`, `top`, `right`, `bottom`, `left` |
| Flex layout | `display: flex`, `flex-direction`, `flex-wrap`, `gap`, `row-gap`, `column-gap`, `justify-content`, `align-items`, `align-self`, `flex-grow`, `flex-shrink`, `flex-basis` |
| Paint | `background-color`, `background-image`, `color` |
| Border | `border`, `border-width`, `border-color`, `border-<side>`, `border-<side>-width`, `border-<side>-color`, `border: none`, `border-radius` |
| Text | `font-size`, `font-weight` (400, 600, 700), `text-align`, `text-transform`, `text-overflow`, `white-space`, `text-shadow` |
| Other | `overflow`, `columns` |

Border radii use textures shipped in `Assets/Art`; the allowed radii are 0–9, 11 and 12 pixels. The compiler reports any other property, and any value it cannot draw, with the file and line.

## States

`:hover`, `:active`, `:focus`, `:disabled` and `:checked` change `color`, `background-color`, `border-color`, `opacity` and `background-image`:

```scss
.button:hover { background-color: $raised; }
.button:checked { border-color: $gold; }
.button:disabled { opacity: 0.55; }
```

Kumi switches between precompiled paints, so a hover costs no layout work.

## Tokens

Keep colors and shared sizes in `src/shared/styles/_tokens.scss` and `@use` them. They are plain Sass variables.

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
