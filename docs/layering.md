# Layering native UI

Use `z-index` for ordering within a container. In a stylesheet compiled for WoW, Kumi reads an
integer and emits `style.zIndex`. The browser renderer can apply the same value to CSS.

```scss
@use "layers";

.unreadBadge {
    @include layers.layer(badge);
}
```

Add Kumi's `styles/` directory to your Sass load paths. Use a direct integer or configure the
mixin's `$levels` map through `@use "layers" with ($levels: (...))` for project-specific names.
The starter levels are `base: 0`, `content: 1`, and `badge: 3`.

A native frame uses the parent's frame level plus one and the offset. Text and image regions
with a specified order use `OVERLAY` with the offset as the sublevel, clamped to −8 through 7.
Omitting the property preserves the default draw layer. The host handles dialog, menu, and
tooltip strata through the WoW window APIs. Group related regions under one parent when their
relative order matters.
