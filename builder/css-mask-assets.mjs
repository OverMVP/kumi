import { prepareRoundedAssets } from "./css-rounded-assets.mjs";
import { createHash } from "node:crypto";
import { encodeRaster } from "./css-raster.mjs";
import { prepareDecorations, encodeDecoration } from "./css-decorations.mjs";

const compiled = new WeakMap();

export function prepareCssImages(classes, addonName, assets, dimensions) {
    const root = `Interface/AddOns/${addonName}/`;
    let cache = compiled.get(assets);
    if (!cache) compiled.set(assets, cache = new Map());

    function packageImage(image, folder) {
        if (image.raster) {
            const key = folder + JSON.stringify(image.raster);
            let output = cache.get(key);
            if (!output) {
                const data = folder === "Decorations" ? encodeDecoration(image.raster) : encodeRaster(image.raster);
                const hash = createHash("sha256").update(data).digest("hex");
                output = `KumiGenerated/${folder}/${hash}.tga`;
                if (!assets.has(output)) assets.set(output, data);
                cache.set(key, output);
            }
            return { path: root + output, ...(image.slice ? { slice: image.slice } : {}) };
        }
        if (image.path) {
            const path = image.path.replace(/^\.\//u, "");
            if (path.startsWith("Assets/")) return { ...image, path: root + path };
        }
        return image;
    }

    function prepare(style) {
        if (style.before) prepare(style.before);
        if (style.after) prepare(style.after);
        if (style.parts) for (const part of Object.values(style.parts)) prepare(part);
        prepareRoundedAssets(style, root, assets);
        prepareDecorations(style, image => packageImage(image, "Decorations"));
        if (style.maskImage) style.maskImage = packageImage(style.maskImage, "Masks");
        if (style.backgroundSize) {
            const path = style.backgroundImage?.path?.replace(/^\.\//u, "");
            const size = path?.startsWith("Assets/") ? dimensions?.(path) : undefined;
            if (!size?.width || !size.height) throw new Error("background-size needs a local TGA in Assets with a known size");
            style.backgroundDimensions = size;
        }
        if (style.backgroundImage) style.backgroundImage = packageImage(style.backgroundImage, "Gradients");
        if (style.backgroundLayers) style.backgroundLayers = style.backgroundLayers.map(image => packageImage(image, "Gradients"));
        for (const variant of style.stateStyles ?? []) prepare(variant.paint);
        for (const variant of style.mediaStyles ?? []) prepare(variant.style);
    }
    for (const style of Object.values(classes)) prepare(style);
}
