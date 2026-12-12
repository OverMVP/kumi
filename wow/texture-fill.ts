import type { Texture } from "./frames";
import { reveal, type SecretValue } from "./native";
import { protect } from "./protect";

/** Paint or clear an atlas on a texture already owned by the view. */
export function setTextureAtlas(this: void, texture: Texture, atlas?: string): boolean {
    return protect(() => {
        if (atlas === undefined) texture.SetTexture(undefined);
        else texture.SetAtlas(atlas);
    }).ok;
}

/** Pass a file ID to the native texture sink without inspecting an opaque value. */
export function setTextureFile(this: void, texture: Texture, id: number | SecretValue<number>): boolean {
    const sink = texture as unknown as { SetTexture(this: object, source: number | SecretValue<number>): boolean | void };
    const result = protect(() => sink.SetTexture(id));
    return result.ok && reveal(result.value) !== false;
}

/** Paint an existing texture. Tiled axes need repeat sampling as well as the native tile flags. */
export function setTextureFill(this: void, texture: Texture, asset: string | number, tileX = false, tileY = false): boolean {
    const loaded = texture.SetTexture(asset, tileX ? "REPEAT" : "CLAMP", tileY ? "REPEAT" : "CLAMP");
    if (loaded === false) return false;
    texture.SetHorizTile(tileX);
    texture.SetVertTile(tileY);
    return true;
}
