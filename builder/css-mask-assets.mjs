import { createHash } from "node:crypto";
import { encodeRaster } from "./css-raster.mjs";
import { prepareDecorations, encodeDecoration } from "./css-decorations.mjs";

const compiled = new WeakMap();

export function prepareCssImages(classes, addonName, assets) {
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
        prepareDecorations(style, image => packageImage(image, "Decorations"));
        if (style.maskImage) style.maskImage = packageImage(style.maskImage, "Masks");
        if (style.backgroundImage) style.backgroundImage = packageImage(style.backgroundImage, "Gradients");
        for (const variant of style.stateStyles ?? []) prepare(variant.paint);
        for (const variant of style.mediaStyles ?? []) prepare(variant.style);
    }
    for (const style of Object.values(classes)) prepare(style);
}
