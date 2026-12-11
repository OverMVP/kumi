import { api, createLocaleFont, createRoundedTextures } from "@kumi/wow";

// Textures shipped in Assets/Art. The build copies the folder next to the addon's Lua.
const base = "Interface\\AddOns\\__ADDON_NAME__\\Assets\\Art\\";
const white = "Interface\\Buttons\\WHITE8X8";

export function artwork(name: string) {
    return { path: base + name + ".tga" };
}

/** Rounded corners and borders drawn from the art in Assets/Art. */
export const rounded = createRoundedTextures({
    resolveArt: (radius, border) =>
        radius === 0 ? (border ? undefined : white) : artwork("Round" + String(radius) + (border ? "Border" : "")).path,
    resolveBorderOutline(radius) {
        if (radius < 2 || radius > 15) return undefined;
        return artwork(
            radius === 4 || radius === 6 || radius === 8 || radius === 11
                ? "Round" + String(radius) + "Border"
                : "Outline" + String(radius),
        ).path;
    },
    resolveBorderCorner: (radius) =>
        radius >= 2 && radius <= 16
            ? { asset: artwork("Corner" + String(radius)).path, extent: radius / 32 }
            : undefined,
    fallback: () => white,
    radii: [4, 6, 8, 11],
    stretched: api.Enum.UITextureSliceMode.Stretched,
});

/** The UI font, with the right glyphs for the client's locale. */
export const uiFont = createLocaleFont("Fonts\\ARIALN.TTF");
