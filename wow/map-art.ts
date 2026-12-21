import { api, isSecret, reveal, revealTable } from "./native";
import { rawField } from "./lua-table";
import { protect } from "./protect";

/** Read a complete, one-based map layer in tile order. Skip layers above the caller's texture budget. */
export function readMapArtLayer(this: void, map: number, index = 1, maxTiles = 64) {
    if (isSecret(map) || isSecret(index) || isSecret(maxTiles)) return;
    const result = protect(() => {
        const layers = revealTable(api.C_Map.GetMapArtLayers?.(map));
        if (!layers) return;
        const layer = revealTable(rawField<(typeof layers)[number]>(layers, index));
        if (!layer) return;
        const width = reveal(layer.layerWidth),
            height = reveal(layer.layerHeight),
            tileWidth = reveal(layer.tileWidth),
            tileHeight = reveal(layer.tileHeight);
        if (width === undefined || width <= 0 || height === undefined || height <= 0 || tileWidth === undefined || tileWidth <= 0 || tileHeight === undefined || tileHeight <= 0) return;
        const count = Math.ceil(width / tileWidth) * Math.ceil(height / tileHeight);
        if (count > maxTiles) return;
        const ids = revealTable(api.C_Map.GetMapArtLayerTextures?.(map, index));
        if (!ids) return;
        const textures: number[] = [];
        for (let i = 1; i <= count; i++) {
            const id = reveal(rawField<number>(ids, i));
            if (id === undefined || id <= 0) return;
            textures.push(id);
        }
        return { width, height, tileWidth, tileHeight, textures };
    });
    return result.ok ? result.value : undefined;
}
