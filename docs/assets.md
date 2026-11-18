# Import images

Put the source image next to its view or in a shared assets directory. Import the file relative to the source file.

```tsx
import { createElement } from "@kumi/core"
import portrait from "../assets/portrait.webp"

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

## Integrate the build

Call `prepareLuaImages` from [builder/lua-assets.mjs](../builder/lua-assets.mjs) before emitting the Lua bundle. Pass the TypeScript program, the current build output, the executable path supplied by `KUMI_PACK_BIN`, and a Lua resolver name in `texturePath`. Define that function in the bundle before its modules load. It receives the texture path relative to the addon's folder and returns the path for the current installation. Add the image `plugin` to TypeScriptToLua's emit plugins. Call `writeManifest` after emitting the bundle successfully.

The generated Lua carries the resolved texture path, intrinsic dimensions, and texture coordinates. Source files with identical bytes share one TGA. The packager copies the relative entries from `assets/<bundle>.json` out of the staged `lua/` tree into the addon that owns the textures. The generated textures live in `KumiGenerated/Assets` alongside the shipped Lua. A development build uses `.kumi` and a production build uses `build`.

Use [viteImageAssets](../builder/vite-assets.mjs) in a Vite preview. PNG, JPEG, and WebP imports expose the source URL. For TGA, configure `viteImageAssets({ pack, cacheDir })` with the kumi-pack executable and a cache directory. The plugin generates a PNG for the browser and watches the TGA source for changes. Imports that explicitly use `?url` remain normal Vite URL imports. If the preview uses TypeScript's Vite ambient types, include `vite/types/importMeta.d.ts` in place of `vite/client` so the framework can declare the image import types.

For a single conversion, run `kumi-pack image ./portrait.webp --image-output ./build/portrait.tga`. Use a `.png` output for browser assets. When piping a TGA to the command on standard input, pass `--image-input-tga`. Adding `--check` verifies the generated output.
