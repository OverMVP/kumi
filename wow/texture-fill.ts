import type { Texture } from "./frames";

/** Paint an existing texture. Tiled axes need repeat sampling as well as the native tile flags. */
export function setTextureFill(this: void, texture: Texture, asset: string | number, tileX = false, tileY = false): boolean {
    const loaded = texture.SetTexture(asset, tileX ? "REPEAT" : "CLAMP", tileY ? "REPEAT" : "CLAMP");
    if (loaded === false) return false;
    texture.SetHorizTile(tileX);
    texture.SetVertTile(tileY);
    return true;
}
