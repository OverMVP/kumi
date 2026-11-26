# Import images

Put the source image next to its view or in a shared assets directory. Import the file relative to the source file.

```tsx
import portrait from "../assets/portrait.png"

export function PlayerPortrait() {
    return (
        <frame width={72} height={72}>
            <image src={portrait} width={64} alt="Player portrait" />
        </frame>
    )
}
```

Omit both dimensions to use the original image size. Set either dimension to keep the aspect ratio. Set both to control the rendered width and height independently. The image can take the same `anchor` and reactive `shown` props as a native frame. The browser renderer uses `alt` for accessible text.

`width` and `height` also accept refs and computed bindings. When only one dimension is bound, the other tracks it using the source aspect ratio. In WoW, `mountNative` accepts an `image(texture, parent, props)` hook to style the mounted texture, for example by attaching a mask.

Use static default imports for PNG, JPG, JPEG, WebP, and TGA. A source can live anywhere inside the workspace. Native textures support dimensions up to 4096 pixels per side. Uncompressed RGB or RGBA TGA files with power-of-two dimensions are copied byte-for-byte. Other decoded images are exported as uncompressed RGBA TGA and padded to power-of-two dimensions when needed. The descriptor carries texture coordinates that keep the padding outside the displayed rectangle.

## Rounded native textures

Use `createRoundedTextures` from `@kumi/wow` to apply nine-slice art to native frames. Supply power-of-two images and return `ImageAsset.path` from `resolveArt` for each exact variant.

```ts
import { api, createRoundedTextures, type Frame } from "@kumi/wow"
import round2 from "./images/Round2.tga"
import round2Border from "./images/Round2Border.tga"

const rounded = createRoundedTextures({
    radii: [2],
    fallback: () => "Interface\\Buttons\\WHITE8X8",
    stretched: api.Enum?.UITextureSliceMode?.Stretched,
    resolveArt: (radius, outline, side) => {
        if (radius === 2 && side === undefined) return (outline ? round2Border : round2).path
    },
})

export function addRoundBackground(panel: Frame) {
    const background = rounded.create(panel, 2)
    background.SetAllPoints(panel)
    return background
}
```

The resolver returns a native path or numeric FileID. Return `undefined` when the requested fill or outline is absent. The helper tries the requested side of the first candidate (if any), then the full variants in descending radius order. Radius zero uses square art. If none loads, the helper applies `fallback()` with zero slice margins and hides missing outlines.

Addons that already ship textures under the `Round` naming convention can keep passing `directory: () => path`. Include the trailing separator. The helper appends names such as `Round2LBorder`.

## Build native image assets

The starter shows a texture supplied by the game. To import artwork in an addon you own, add `node_modules/@overmvp/kumi/src/image-imports.d.ts` to the project's `tsconfig.json` `files` list. Keep the image under the project root and use a relative default import in TSX.

For converted artwork, pass the final addon output folder with `--addon-assets-dir`. Add these arguments to the starter's `pack("compile", ...)` call in `scripts/build.mjs`.

```sh
npm exec -- kumi pack compile src/app/main.tsx --tsconfig tsconfig.json --addon-entry --addon-assets-dir build/addons/MyAddon --compile-output build/addons/MyAddon/MyAddon.lua
```

The compiler places converted images in `KumiGenerated/Assets` under that folder. Ship those generated textures alongside the Lua and TOC. Identical source bytes resolve to one generated texture. A ready-to-use uncompressed, power-of-two TGA imported from the project-level `Assets` directory keeps its relative path. Copy that `Assets` directory to the addon output when using direct textures.

For one manual conversion, run `npm exec -- kumi pack image ./portrait.webp --image-output ./build/portrait.tga`. Add `--check` to verify an existing output.
