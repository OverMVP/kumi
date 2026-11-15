import type { Frame, StatusBar, Texture } from "./frames";

type Layer = Parameters<Frame["CreateTexture"]>[1];
type FillMask = ReturnType<StatusBar["CreateMaskTexture"]>;
type SliceTexture = Pick<FillMask, "SetTexture" | "SetTextureSliceMargins" | "SetTextureSliceMode">;
export type RoundedTextureSide = "left" | "right";

export interface RoundedTextureOptions {
    directory(this: void): string;
    fallback(this: void): string;
    readonly radii: readonly number[];
    readonly stretched?: number;
}

export interface MaskedStatusBarFill {
    setRadius(this: void, radius: number, side?: RoundedTextureSide): FillMask | undefined;
}

export interface RoundedTextures {
    create(this: void, parent: Frame, radius: number, outline?: boolean, layer?: Layer, sublevel?: number,
        side?: RoundedTextureSide): Texture;
    apply(this: void, texture: Texture, radius: number, outline?: boolean, side?: RoundedTextureSide): void;
    bindStatusBarFill(this: void, bar: StatusBar, fill: Texture): MaskedStatusBarFill;
}

const maskWrap = "CLAMPTOBLACKADDITIVE";

/** Apply host-supplied Round textures with native nine-slice margins. */
export function createRoundedTextures(this: void, { directory, fallback, radii, stretched }: RoundedTextureOptions): RoundedTextures {
    const rounded = radii.filter(radius => radius > 0).sort((left, right) => right - left);
    const square = [0];
    const hasRadiusTwo = rounded.includes(2);

    function setArt(texture: SliceTexture, path: string, margin: number, wrap?: string): boolean {
        const found = wrap === undefined ? texture.SetTexture(path) : texture.SetTexture(path, wrap, wrap);
        if (found === false) return false;
        if (stretched !== undefined && texture.SetTextureSliceMargins && texture.SetTextureSliceMode) {
            texture.SetTextureSliceMargins(margin, margin, margin, margin);
            texture.SetTextureSliceMode(stretched);
        }
        return true;
    }

    function tryRound(texture: SliceTexture, radius: number, outline: boolean, side?: RoundedTextureSide, wrap?: string): boolean {
        const candidates = radius <= 0 ? square : rounded;
        let index = candidates.findIndex(candidate => candidate <= radius);
        if (index < 0) index = Math.max(0, candidates.length - 1);

        const prefix = directory() + "Round";
        const border = outline ? "Border" : "";
        const edge = side === "left" ? "L" : side === "right" ? "R" : "";
        const first = candidates[index];
        if (first !== undefined && edge !== "" && setArt(texture, prefix + first + edge + border, first, wrap)) return true;

        // Keep an outline's faint second pixel outside the stretched center.
        const minimumMargin = outline ? 2 : 1;
        for (; index < candidates.length; index++) {
            const candidate = candidates[index];
            if (setArt(texture, prefix + candidate + border, Math.max(minimumMargin, candidate), wrap)) return true;
        }

        // The client may only know the older radius-two art until it restarts.
        return candidates[candidates.length - 1] === 1 && hasRadiusTwo && setArt(texture, prefix + 2 + border, 2, wrap);
    }

    function setWhite(texture: SliceTexture, wrap?: string): void {
        if (wrap === undefined) texture.SetTexture(fallback());
        else texture.SetTexture(fallback(), wrap, wrap);
        texture.SetTextureSliceMargins?.(0, 0, 0, 0);
    }

    function apply(this: void, texture: Texture, radius: number, outline = false, side?: RoundedTextureSide): void {
        texture.SetAlpha(1);
        if (tryRound(texture, radius, outline, side)) return;
        setWhite(texture);
        if (outline) texture.SetAlpha(0);
    }

    function create(this: void, parent: Frame, radius: number, outline?: boolean, layer: Layer = "BACKGROUND", sublevel?: number,
        side?: RoundedTextureSide): Texture {
        const texture = parent.CreateTexture(undefined, layer, undefined, sublevel);
        apply(texture, radius, outline, side);
        return texture;
    }

    /** Keep the mask anchored to the bar while the native fill changes size. */
    function bindStatusBarFill(this: void, bar: StatusBar, fill: Texture): MaskedStatusBarFill {
        let mask: FillMask | undefined;
        let activeMask: FillMask | undefined;
        let previousRadius: number | undefined;
        let previousSide: RoundedTextureSide | undefined;

        function setRadius(this: void, radius: number, side?: RoundedTextureSide): FillMask | undefined {
            if (radius === previousRadius && side === previousSide) return activeMask;
            previousRadius = radius;
            previousSide = side;

            if (radius > 0 && stretched !== undefined && typeof bar.CreateMaskTexture === "function"
                && typeof fill.AddMaskTexture === "function" && typeof fill.RemoveMaskTexture === "function") {
                if (!mask) {
                    mask = bar.CreateMaskTexture();
                    mask.SetAllPoints(bar);
                }
                if (typeof mask.SetTextureSliceMargins === "function" && typeof mask.SetTextureSliceMode === "function"
                    && tryRound(mask, radius, false, side, maskWrap)) {
                    if (!activeMask) {
                        setWhite(fill);
                        fill.AddMaskTexture(mask);
                        activeMask = mask;
                    }
                    return activeMask;
                }
            }

            if (activeMask) {
                // Overlays can retain the mask until their next refresh.
                setWhite(activeMask, maskWrap);
                fill.RemoveMaskTexture(activeMask);
                activeMask = undefined;
            }
            if (radius > 0) apply(fill, radius, false, side);
            else setWhite(fill);
            return undefined;
        }

        return { setRadius };
    }

    return { create, apply, bindStatusBarFill };
}
