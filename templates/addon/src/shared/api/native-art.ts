import { createLocaleFont } from "@kumi/wow";

// Textures shipped in Assets/Art. The build copies the folder next to the addon's Lua.
const base = "Interface\\AddOns\\__ADDON_NAME__\\Assets\\Art\\";

export function artwork(name: string) {
    return { path: base + name + ".tga" };
}

/** The UI font, with the right glyphs for the client's locale. */
export const uiFont = createLocaleFont("Fonts\\ARIALN.TTF");
