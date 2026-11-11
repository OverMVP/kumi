# Import images

Put the source image next to its view or in a shared assets directory. Import the file relative to the source file.

```tsx
import * as UI from "@kumi/core"
import portrait from "../assets/portrait.webp"

export function PlayerPortrait() {
    return (
        <frame width={72} height={72}>
            <UI.Image src={portrait} width={64} alt="Player portrait" />
        </frame>
    )
}
```

Omit both dimensions to use the original image size. Set either dimension to keep the aspect ratio. Set both to control the rendered width and height independently. The image can take the same `anchor` and reactive `shown` props as a native frame. The browser renderer uses `alt` for accessible text.

The supported source formats are PNG, JPG, JPEG, and WebP. A source can live anywhere inside the workspace. Use a static default import, including the file extension. Native textures use lossless RGBA, up to 4096 pixels per side. Images with non-power-of-two dimensions are padded and the generated texture coordinates keep the padding outside the displayed rectangle.

## Integrate the build

Call `prepareLuaImages` from [builder/lua-assets.mjs](../builder/lua-assets.mjs) before emitting the Lua bundle. Pass the TypeScript program, the WoW addon directory name, the current build output, and the executable path supplied by `KUMI_PACK_BIN`. Add its `plugin` to TypeScriptToLua's emit plugins. Call `writeManifest` after emitting the bundle successfully.

The generated Lua carries the texture path, intrinsic dimensions, and texture coordinates. Source files with identical bytes share one TGA. The packager copies the entries from `assets/<bundle>.json` out of the staged `lua/` tree into the addon whose name you passed to the builder. Paths are relative to that addon's folder. The generated textures live in `KumiGenerated/Assets` alongside the shipped Lua. A development build uses `.kumi` and a production build uses `build`.

Use [viteImageAssets](../builder/vite-assets.mjs) in a Vite preview. The plugin exposes the original image URL through the same typed descriptor. Imports that explicitly use `?url` remain normal Vite URL imports. If the preview uses TypeScript's Vite ambient types, include `vite/types/importMeta.d.ts` in place of `vite/client` so the framework can declare the image import types.

For a single conversion, run `kumi-pack image ./portrait.webp --image-output ./build/portrait.tga`. Adding `--check` verifies the generated output.
