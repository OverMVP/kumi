// The native converter knows the color count only after decoding the PNG.
// Keep the original module ID, but use the actual filename in every entry.
export function textureOutput(image, assets, cache, target, convert) {
    const { path, format } = image;
    const forever = target === "forever" && path.endsWith(".blp");
    const fallback = forever ? path.slice(0, -4) + ".tga" : undefined;
    // A PNG may also be imported outside the compression rules under a different
    // name. Its ordinary TGA cache entry cannot decide this import's format.
    const cacheFormat = forever ? "forever-blp" : format;
    for (const output of forever ? [path, fallback] : [path]) {
        const dimensions = cache?.restoreTexture(assets, output, cacheFormat);
        if (dimensions) return { output, dimensions, restored: true };
    }
    const fields = convert(forever).trim().split(/\s+/u);
    let output = path;
    if (fallback && fields[4] === "tga") {
        output = fallback;
        fields.pop();
    }
    if (fields.length !== 4) throw new Error("Invalid texture conversion result for " + path);
    const dimensions = fields.join("\t");
    cache?.storeTexture(assets, output, cacheFormat, dimensions);
    return { output, dimensions, restored: false };
}
