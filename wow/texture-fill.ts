import type { Frame, MaskTexture, Texture } from "./frames";
import { reveal, type SecretValue } from "./native";
import { protectNative } from "./protect";

function writeAtlas(this: void, texture: Texture, atlas?: string) {
    if (atlas === undefined) texture.SetTexture(undefined);
    else texture.SetAtlas(atlas);
}

function writeFile(this: void, texture: Texture, id: number | SecretValue<number>) {
    const sink = texture as unknown as { SetTexture(this: object, source: number | SecretValue<number>): boolean | void };
    return sink.SetTexture(id);
}

/** Paint or clear an atlas on a texture already owned by the view. */
export function setTextureAtlas(this: void, texture: Texture, atlas?: string): boolean {
    const [success] = protectNative(writeAtlas, texture, atlas);
    return success;
}

/** Pass a file ID to the native texture sink without inspecting an opaque value. */
export function setTextureFile(this: void, texture: Texture, id: number | SecretValue<number>): boolean {
    const [success, value] = protectNative(writeFile, texture, id);
    return success && reveal(value) !== false;
}

/** Paint an existing texture. Tiled axes need repeat sampling as well as the native tile flags. */
export function setTextureFill(this: void, texture: Texture, asset: string | number, tileX = false, tileY = false): boolean {
    const loaded = texture.SetTexture(asset, tileX ? "REPEAT" : "CLAMP", tileY ? "REPEAT" : "CLAMP");
    if (loaded === false) return false;
    texture.SetHorizTile(tileX);
    texture.SetVertTile(tileY);
    return true;
}

/** Allocate one non-interactive region on an existing native host. Reuse it for subsequent paints. */
export function createTextureLayer(this: void, host: Frame, layer: Parameters<Frame["CreateTexture"]>[1], level = 0): Texture {
    return host.CreateTexture(undefined, layer, undefined, level);
}

export function tintTexture(this: void, region: Texture, red: number, green: number, blue: number, alpha = 1): void {
    region.SetVertexColor(red, green, blue, alpha);
}

/** Sample transparent black beyond both edges of an alpha mask. */
export function setMaskPath(this: void, mask: MaskTexture, path: string): boolean {
    return mask.SetTexture(path, "CLAMPTOBLACKADDITIVE", "CLAMPTOBLACKADDITIVE") !== false;
}

export function readTextureMask(this: void, texture: Texture, index = 1): MaskTexture | undefined {
    return reveal(texture.GetMaskTexture?.(index)) as MaskTexture | undefined;
}
