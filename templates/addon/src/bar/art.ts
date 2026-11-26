import { api, createRoundedTextures, reveal, type FontString, type Frame, type FrameMap, type Texture } from "@kumi/wow";

const base = "Interface\\AddOns\\__ADDON_NAME__\\Art\\";
const white = "Interface\\Buttons\\WHITE8X8";
const sans = "Fonts\\ARIALN.TTF";

export function artwork(name: string) {
    return { path: base + name + ".tga" };
}

export const rounded = createRoundedTextures({
    resolveArt: (radius, border) => radius === 0 ? (border ? undefined : white)
        : artwork("Round" + String(radius) + (border ? "Border" : "")).path,
    fallback: () => white,
    radii: [4, 6, 8, 11],
    stretched: api.Enum.UITextureSliceMode.Stretched,
});

export function pixelAligned(texture: Texture) {
    texture.SetSnapToPixelGrid?.(false);
    texture.SetTexelSnappingBias?.(0);
}

export function drawGlyph(parent: Frame, name: string, size: number, x?: number) {
    const texture = parent.CreateTexture(undefined, "ARTWORK");
    const point = x === undefined ? "CENTER" : "LEFT";
    texture.SetPoint(point, parent, point, x ?? 0, 0);
    texture.SetSize(size, size);
    texture.SetTexture(artwork(name).path);
    texture.SetVertexColor(0.65, 0.74, 0.83, 1);
    pixelAligned(texture);
    return texture;
}

export function uiFont(text: FontString | FrameMap["EditBox"], size: number) {
    const [existing] = text.GetFont();
    const raw = reveal(existing);
    const previous = typeof raw === "string" ? raw : undefined;
    // WoW uses different font families for some scripts. Keep the client's fallback for those locales.
    const locale = api.GetLocale();
    const path = locale === "ruRU" || locale === "koKR" || locale === "zhCN" || locale === "zhTW"
        ? previous ?? sans : sans;
    if (!text.SetFont(path, size, "") && previous !== undefined && path !== previous) text.SetFont(previous, size, "");
    text.SetShadowOffset(0, 0);
}
