import type { OwnedReadonlyArray } from "../src/owned-collections";
import type { Frame, StatusBar, Texture } from "./frames";

type Layer = Parameters<Frame["CreateTexture"]>[1];
type FillMask = ReturnType<StatusBar["CreateMaskTexture"]>;
type SliceTexture = Pick<FillMask, "SetTexture" | "SetTextureSliceMargins" | "SetTextureSliceMode">;
type TextureAsset = NonNullable<Parameters<SliceTexture["SetTexture"]>[0]>;
export type RoundedTextureSide = "left" | "right";

export interface RoundedBorderCorner {
    readonly asset: string | number;
    /** UV extent of the upper-left cutout. The renderer mirrors it for other corners. */
    readonly extent: number;
}

export interface RoundedTextureOptions {
    directory(this: void): string;
    readonly resolveArt?: never;
    fallback(this: void): string;
    readonly radii: readonly number[];
    readonly stretched?: number;
    /** Resolve a sliced outline with a one-texel stroke at the requested physical radius. Zero selects square art. */
    resolveBorderOutline?(this: void, radius: number): TextureAsset | undefined;
    /** Matching solid fill on the physical pixel grid. Also provides exact CSS masks for integer radii. */
    resolveBorderFill?(this: void, radius: number): TextureAsset | undefined;
    /** Resolve the inner cutout for a one-texel stroke at an integer display radius. */
    resolveBorderCorner?(this: void, radius: number): RoundedBorderCorner | undefined;
}

export interface RoundedTextureResolverOptions extends Omit<RoundedTextureOptions, "directory" | "resolveArt"> {
    readonly directory?: never;
    /** Resolve an exact variant to a native path or FileID, or return undefined when absent. */
    resolveArt(this: void, radius: number, outline: boolean, side?: RoundedTextureSide): TextureAsset | undefined;
}

export interface MaskedStatusBarFill {
    setRadius(this: void, radius: number, side?: RoundedTextureSide): FillMask | undefined;
}

export interface RoundedTextures {
    create(this: void, parent: Frame, radius: number, outline?: boolean, layer?: Layer, sublevel?: number,
        side?: RoundedTextureSide): Texture;
    apply(this: void, texture: Texture, radius: number, outline?: boolean, side?: RoundedTextureSide): void;
    /** Install an exact registered radius on a caller-owned mask. */
    applyMask(this: void, mask: FillMask, radius: number): boolean;
    /** Paint an exact solid fill when the client supports native slicing. */
    applyExactFill?(this: void, texture: Texture, radius: number): boolean;
    readonly borderOutline?: {
        readonly stretched: number;
        resolve(this: void, radius: number): TextureAsset | undefined;
        resolveFill?(this: void, radius: number): TextureAsset | undefined;
    };
    resolveBorderCorner?(this: void, radius: number): RoundedBorderCorner | undefined;
    bindStatusBarFill(this: void, bar: StatusBar, fill: Texture, options?: { readonly preserveTexture?: boolean }): MaskedStatusBarFill;
}

const maskWrap = "CLAMPTOBLACKADDITIVE";

/** Apply host-supplied Round textures with native nine-slice margins. */
export function createRoundedTextures(this: void, { directory, resolveArt, fallback, radii, stretched, resolveBorderCorner, resolveBorderOutline, resolveBorderFill }:
    RoundedTextureOptions | RoundedTextureResolverOptions): RoundedTextures {
    const rounded = (radii as OwnedReadonlyArray<number>).filter(radius => radius > 0).sort((left, right) => right - left);
    const square = [0];
    const hasRadiusTwo = rounded.includes(2);

    function readArt(prefix: string, radius: number, outline: boolean, side?: RoundedTextureSide): TextureAsset | undefined {
        if (resolveArt !== undefined) return resolveArt(radius, outline, side);
        const edge = side === "left" ? "L" : side === "right" ? "R" : "";
        return prefix + radius + edge + (outline ? "Border" : "");
    }

    function setArt(texture: SliceTexture, asset: TextureAsset | undefined, margin: number, wrap?: string): boolean {
        if (asset === undefined) return false;
        const found = wrap === undefined ? texture.SetTexture(asset) : texture.SetTexture(asset, wrap, wrap);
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

        const prefix = directory === undefined ? "" : directory() + "Round";
        const first = candidates[index];
        if (first !== undefined && (side === "left" || side === "right")
            && setArt(texture, readArt(prefix, first, outline, side), first, wrap)) return true;

        // Keep an outline's faint second pixel outside the stretched center.
        const minimumMargin = outline ? 2 : 1;
        while (index < candidates.length) {
            const candidate = candidates[index];
            if (setArt(texture, readArt(prefix, candidate, outline), Math.max(minimumMargin, candidate), wrap)) return true;
            index++;
        }

        // Retain the older radius-two fallback after the smallest candidate fails.
        return candidates[candidates.length - 1] === 1 && hasRadiusTwo && setArt(texture, readArt(prefix, 2, outline), 2, wrap);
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

    function applyExact(texture: SliceTexture, radius: number, wrap?: string): boolean {
        if (stretched === undefined || typeof texture.SetTextureSliceMargins !== "function"
            || typeof texture.SetTextureSliceMode !== "function") return false;
        const prefix = directory === undefined ? "" : directory() + "Round";
        if (rounded.includes(radius) && setArt(texture, readArt(prefix, radius, false), radius, wrap)) return true;
        return Number.isFinite(radius) && radius > 0 && Math.floor(radius) === radius
            && setArt(texture, resolveBorderFill?.(radius), radius, wrap);
    }

    function applyMask(this: void, mask: FillMask, radius: number): boolean {
        return applyExact(mask, radius, maskWrap);
    }

    function applyExactFill(this: void, texture: Texture, radius: number): boolean {
        return applyExact(texture, radius);
    }

    /** Keep the mask anchored to the bar while the native fill changes size. */
    function bindStatusBarFill(this: void, bar: StatusBar, fill: Texture, options?: { readonly preserveTexture?: boolean }): MaskedStatusBarFill {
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
                if (mask === undefined) {
                    mask = bar.CreateMaskTexture();
                    mask.SetAllPoints(bar);
                }
                const exact = side === undefined && applyExact(mask, radius, maskWrap);
                if (exact || typeof mask.SetTextureSliceMargins === "function" && typeof mask.SetTextureSliceMode === "function"
                    && tryRound(mask, radius, false, side, maskWrap)) {
                    if (activeMask === undefined) {
                        if (options?.preserveTexture !== true) setWhite(fill);
                        fill.AddMaskTexture(mask);
                        activeMask = mask;
                    }
                    return activeMask;
                }
            }

            if (activeMask !== undefined) {
                // Overlays can retain the mask until their next refresh.
                setWhite(activeMask, maskWrap);
                fill.RemoveMaskTexture(activeMask);
                activeMask = undefined;
            }
            if (options?.preserveTexture !== true) {
                if (radius > 0) apply(fill, radius, false, side);
                else setWhite(fill);
            }
            return undefined;
        }

        return { setRadius };
    }

    const borderOutline = stretched === undefined || resolveBorderOutline === undefined
        ? undefined : { stretched, resolve: resolveBorderOutline, resolveFill: resolveBorderFill };
    return { create, apply, applyMask, applyExactFill, bindStatusBarFill, resolveBorderCorner, borderOutline };
}
