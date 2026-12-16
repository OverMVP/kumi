import type { MaskTexture, Texture } from "./frames";
import type { RoundedBorderCorner } from "./rounded-texture";

export interface SurfaceTexture {
    texture: Texture;
    shown: boolean;
    masked: boolean;
    cutout?: RoundedBorderCorner["asset"];
    red?: number;
    green?: number;
    blue?: number;
    alpha?: number;
}

export function shown(layer: SurfaceTexture, visible: boolean) {
    if (layer.shown === visible) return;
    layer.texture.SetShown(visible);
    layer.shown = visible;
}

export function tint(layer: SurfaceTexture, red: number, green: number, blue: number, alpha: number) {
    if (layer.red === red && layer.green === green && layer.blue === blue && layer.alpha === alpha) return;
    layer.texture.SetVertexColor(red, green, blue, alpha);
    layer.red = red;
    layer.green = green;
    layer.blue = blue;
    layer.alpha = alpha;
}

export function attach(layer: SurfaceTexture, next: MaskTexture) {
    if (!layer.masked) {
        layer.texture.AddMaskTexture(next);
        layer.masked = true;
    }
}

export function detach(layer: SurfaceTexture, old: MaskTexture) {
    if (layer.masked) {
        layer.texture.RemoveMaskTexture(old);
        layer.masked = false;
    }
}
