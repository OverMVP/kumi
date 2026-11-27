# Import images

Keep images beside their components or in a shared assets directory. Import a file relative to the component and pass it to `<image>`.

```tsx
import type { NodeRef } from "@kumi/core"
import styles from "@kumi/styles/shared/ui/Portrait"
import portrait from "../assets/portrait.png"

interface PlayerPortraitProps {
    readonly label: string
    readonly ref?: NodeRef<"image">
}

export function PlayerPortrait(props: PlayerPortraitProps) {
    return <image src={portrait} className={styles.portrait} alt={props.label} nodeRef={props.ref} />
}
```

```scss
// src/shared/ui/Portrait.module.scss
.portrait { width: 64px; }
```

Omit both dimensions to use the source size. Set one dimension to keep the aspect ratio or both to set the rendered dimensions independently.

Run `npm run build` as usual. Kumi converts PNG, JPG, JPEG and WebP to WoW textures and packages them with the addon. TGA imports also work. The build reuses an imported texture with identical source bytes and preserves transparency. Files in the project's `Assets/` directory ship with the addon at the same relative paths.

The [Quick Bar close button](../templates/addon/src/shared/ui/Glyph.tsx) uses a PNG import. [ActionIcon](../templates/addon/src/modules/quick-bar/ui/ActionIcon.tsx) displays artwork supplied by the game. For panel decoration, use `border` and `border-radius` in [SCSS](css-v1.md).
