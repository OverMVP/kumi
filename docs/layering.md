# Layering native UI

## Root layer at mount

Use `rootLayer` in `mountNative` when the host needs a particular WoW strata for an overlay.
It applies to the one root frame of that mount, including a frame wrapped in a single-child fragment or transition.

```tsx
import { mountNative, type NativeRootLayer } from "@kumi/wow";

const rootLayer = { strata: "DIALOG", level: 40 } satisfies NativeRootLayer;
const mounted = mountNative(parent, runtime, () => (
    <div width={360} height={160}>
        <span style={{ zIndex: 3 }}>Settings</span>
    </div>
), { rootLayer });

if (mounted.ok) owner.onDispose(mounted.value.dispose);
```

`strata` accepts a native `FrameStrata`, from `WORLD` through `TOOLTIP`. `level` is an optional absolute integer from 0 through 10000.
An explicit level takes precedence over the root's `style.zIndex`. Omitting the level uses the existing root layout behavior.
Kumi applies and confirms the requested strata and level before frame hooks, descendants, or refs run.

Use this option for host-owned unprotected overlays. Kumi checks whether the native parent and root are accessible.
During combat lockdown, their protection states must both be readable and unprotected.
Inaccessible states, native errors, and rejected root readback return a failed `Result`. Mount scope disposal attempts to hide a root already created. The client can refuse `Hide` if the root becomes protected during combat.

The host chooses the strata and level for each overlay and can mount independent overlays separately.
The layer is set once at mount. Later calls to `reparentFrame` use their normal relative ordering behavior.
Promotion with `SetToplevel` and fixed strata or frame levels belong to host window management.

## Local order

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

A child frame with `zIndex` uses the parent's frame level plus one and the offset, clamped to 0 through 10000.
A descendant that reaches the cap still mounts. Native layer readback applies only to the requested root layer.
Text and image regions with a specified order use `OVERLAY` with the offset as the sublevel, clamped to −8 through 7.
Omitting the property preserves the default draw layer. Group related regions under one parent when their relative order matters.

For scoped dismissal and tooltips on these mounts, see [native element events](element-events.md).
