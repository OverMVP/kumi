import { createHash } from "node:crypto";

const samples = 256;
const thickness = 4;

function alphaAt(stops, position) {
    if (position < stops[0].position) return stops[0].alpha;
    const next = stops.findIndex(stop => stop.position > position);
    if (next === -1) return stops.at(-1).alpha;
    const before = stops[next - 1], after = stops[next];
    const amount = (position - before.position) / (after.position - before.position);
    return Math.round(before.alpha + (after.alpha - before.alpha) * amount);
}

function encodeMask({ axis, reverse, stops }) {
    const horizontal = axis === "HORIZONTAL";
    const width = horizontal ? samples : thickness;
    const height = horizontal ? thickness : samples;
    const data = Buffer.alloc(18 + width * height * 4, 255);
    data.fill(0, 0, 18);
    data[2] = 2; // Uncompressed truecolor.
    data.writeUInt16LE(width, 12);
    data.writeUInt16LE(height, 14);
    data[16] = 32;
    data[17] = 0x28; // Eight bits of alpha, origin at the top left.
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const sample = horizontal ? x : height - 1 - y;
            const position = (reverse ? samples - 1 - sample : sample) / (samples - 1);
            data[18 + (y * width + x) * 4 + 3] = alphaAt(stops, position);
        }
    }
    return data;
}

export function prepareCssMaskImages(classes, addonName, assets) {
    const root = `Interface/AddOns/${addonName}/`;
    for (const style of Object.values(classes)) {
        const mask = style.maskImage;
        if (mask === undefined) continue;
        if ("gradient" in mask) {
            const data = encodeMask(mask.gradient);
            const hash = createHash("sha256").update(data).digest("hex");
            const output = `KumiGenerated/Masks/${hash}.tga`;
            if (!assets.has(output)) assets.set(output, data);
            style.maskImage = { path: root + output };
        } else {
            const path = mask.path.replace(/^\.\//u, "");
            if (path.startsWith("Assets/")) style.maskImage = { path: root + path };
        }
    }
}
