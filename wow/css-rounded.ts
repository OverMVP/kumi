import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import type { CssV1Style, CssTokenRecipe } from "../src/css-v1";
import { api } from "./native";
import { createRoundedTextures, type RoundedTextures } from "./rounded-texture";

/** Private compiler metadata, separate from the authored CSS API. */
type RoundedAssetPlan = NonNullable<CssV1Style["roundedAssets"]>;
const registry: Record<string, RoundedTextures | undefined> = {};

/** Share the immutable resolver across controls. The generated plan never probes for missing assets. */
export function cssRoundedTextures(this: void, assets: RoundedAssetPlan): RoundedTextures {
    const { directory, limit, exact, outline } = assets;
    const key = directory + String(limit) + (exact ? "single" : "range") + (outline ? "border" : "mask");
    const previous = registry[key];
    if (previous !== undefined) return previous;
    function fill(this: void, radius: number) {
        if (radius < 1 || radius > limit || (exact && radius !== limit)) return undefined;
        return directory + "Fill" + String(radius) + ".tga";
    }
    function stroke(this: void, radius: number) {
        if (!outline || radius < 0 || radius > limit || (exact && radius !== limit)) return undefined;
        return directory + "Stroke" + String(radius) + ".tga";
    }
    const radii = ownedArray<number>();
    for (let r = exact ? limit : 1; r <= limit; r++) radii.push(r);
    const rounded = createRoundedTextures({
        radii,
        resolveArt: (radius, edge) => edge ? stroke(radius) : fill(radius),
        resolveBorderOutline: outline ? stroke : undefined,
        resolveBorderFill: fill,
        fallback: () => "Interface/Buttons/WHITE8X8",
        stretched: api.Enum?.UITextureSliceMode?.Stretched,
    });
    registry[key] = rounded;
    return rounded;
}

// Use the authored units for both layers of a plain CSS shape. Scaling the
// physical cap independently can leave too little room for the center of a short control.
export function useLogicalSlices(this: void, style: CssV1Style & { readonly backgroundColor?: string }): boolean {
    const border = style.border;
    if (!style.roundedAssets?.outline || !border || style.backgroundColor === undefined || style.borderImage || style.cornerStroke) return false;
    const edge = border.top;
    if (!edge || edge.width !== 1 || border.left?.width !== 1 || border.bottom?.width !== 1 || border.right?.width !== 1) return false;
    if (border.left.color !== edge.color || border.right.color !== edge.color || border.bottom.color !== edge.color) return false;
    if (style.styleTokens !== undefined) {
        let shared: CssTokenRecipe | undefined;
        let count = 0;
        for (const token of style.styleTokens as OwnedReadonlyArray<CssTokenRecipe>) {
            const path = token.path as OwnedReadonlyArray<string | number>;
            if (path[0] !== "border") continue;
            if (token.kind !== "color" || path[2] !== "color") return false;
            if (shared && (shared.token !== token.token || shared.mix?.key !== token.mix?.key)) return false;
            shared = token;
            count++;
        }
        // Independent side tokens can share a fallback yet diverge on a later update.
        if (count !== 0 && count !== 4) return false;
    }
    return true;
}
