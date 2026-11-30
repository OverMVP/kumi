import type { Texture } from "./frames";
import { protect } from "./protect";

/** Paint or clear an atlas on a texture already owned by the view. */
export function setTextureAtlas(this: void, texture: Texture, atlas?: string): boolean {
    return protect(() => {
        if (atlas === undefined) texture.SetTexture(undefined);
        else texture.SetAtlas(atlas);
    }).ok;
}

/** Paint an existing texture. Tiled axes need repeat sampling as well as the native tile flags. */
export function setTextureFill(this: void, texture: Texture, asset: string | number, tileX = false, tileY = false): boolean {
    const loaded = texture.SetTexture(asset, tileX ? "REPEAT" : "CLAMP", tileY ? "REPEAT" : "CLAMP");
    if (loaded === false) return false;
    texture.SetHorizTile(tileX);
    texture.SetVertTile(tileY);
    return true;
}
