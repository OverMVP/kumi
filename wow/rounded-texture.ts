import type { Frame, Texture } from "./frames";

type Layer = Parameters<Frame["CreateTexture"]>[1];
export type RoundedTextureSide = "left" | "right";

export interface RoundedTextureOptions {
    directory(this: void): string;
    fallback(this: void): string;
    readonly radii: readonly number[];
    readonly stretched?: number;
}

export interface RoundedTextures {
    create(this: void, parent: Frame, radius: number, outline?: boolean, layer?: Layer, sublevel?: number,
        side?: RoundedTextureSide): Texture;
    apply(this: void, texture: Texture, radius: number, outline?: boolean, side?: RoundedTextureSide): void;
}

/** Apply host-supplied Round textures with native nine-slice margins. */
export function createRoundedTextures(this: void, { directory, fallback, radii, stretched }: RoundedTextureOptions): RoundedTextures {
    const rounded = radii.filter(radius => radius > 0).sort((left, right) => right - left);
    const square = [0];
    const hasRadiusTwo = rounded.includes(2);

    function setArt(texture: Texture, path: string, margin: number): boolean {
        if (texture.SetTexture(path) === false) return false;
        if (stretched !== undefined && texture.SetTextureSliceMargins && texture.SetTextureSliceMode) {
            texture.SetTextureSliceMargins(margin, margin, margin, margin);
            texture.SetTextureSliceMode(stretched);
        }
        return true;
    }

    function apply(this: void, texture: Texture, radius: number, outline = false, side?: RoundedTextureSide): void {
        const candidates = radius <= 0 ? square : rounded;
        let index = candidates.findIndex(candidate => candidate <= radius);
        if (index < 0) index = Math.max(0, candidates.length - 1);

        texture.SetAlpha(1);
        const prefix = directory() + "Round";
        const border = outline ? "Border" : "";
        const edge = side === "left" ? "L" : side === "right" ? "R" : "";
        const first = candidates[index];
        if (first !== undefined && edge !== "" && setArt(texture, prefix + first + edge + border, first)) return;

        // Keep an outline's faint second pixel outside the stretched center.
        const minimumMargin = outline ? 2 : 1;
        for (; index < candidates.length; index++) {
            const candidate = candidates[index];
            if (setArt(texture, prefix + candidate + border, Math.max(minimumMargin, candidate))) return;
        }

        // The client may only know the older radius-two art until it restarts.
        if (candidates[candidates.length - 1] === 1 && hasRadiusTwo && setArt(texture, prefix + 2 + border, 2)) return;
        texture.SetTexture(fallback());
        if (outline) texture.SetAlpha(0);
    }

    function create(this: void, parent: Frame, radius: number, outline?: boolean, layer: Layer = "BACKGROUND", sublevel?: number,
        side?: RoundedTextureSide): Texture {
        const texture = parent.CreateTexture(undefined, layer, undefined, sublevel);
        apply(texture, radius, outline, side);
        return texture;
    }

    return { create, apply };
}
