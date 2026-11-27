import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const size = 32;
const samples = 4;
const disk = (x, y, radius) => x * x + y * y <= radius * radius;

function rounded(x, y, radius, inset = 0) {
    const edge = size / 2 - inset;
    if (Math.abs(x) > edge || Math.abs(y) > edge) return false;
    return disk(Math.max(0, Math.abs(x) - edge + radius), Math.max(0, Math.abs(y) - edge + radius), radius);
}

function line(x, y, x1, y1, x2, y2, radius) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    return disk(x - x1 - dx * t, y - y1 - dy * t, radius);
}

function tga(contains) {
    // Uncompressed BGRA, top-left origin, eight alpha bits. Sample edges before quantizing alpha.
    const file = Buffer.alloc(18 + size * size * 4, 255);
    file.fill(0, 0, 18);
    file[2] = 2;
    file.writeUInt16LE(size, 12);
    file.writeUInt16LE(size, 14);
    file[16] = 32;
    file[17] = 0x28;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let coverage = 0;
            for (let sy = 0; sy < samples; sy++) {
                for (let sx = 0; sx < samples; sx++) {
                    if (contains(x + (sx + 0.5) / samples - size / 2, y + (sy + 0.5) / samples - size / 2)) coverage++;
                }
            }
            file[18 + (y * size + x) * 4 + 3] = Math.round(255 * coverage / (samples * samples));
        }
    }
    return file;
}

export function writeArt(addon) {
    const directory = join(addon, "Art");
    mkdirSync(directory, { recursive: true });
    const write = (name, contains) => writeFileSync(join(directory, name + ".tga"), tga(contains));
    // These corner widths match the native nine-slice margins in src/bar/art.ts.
    for (const radius of [4, 6, 8, 11]) {
        write("Round" + radius, (x, y) => rounded(x, y, radius));
        write("Round" + radius + "Border", (x, y) => rounded(x, y, radius) && !rounded(x, y, radius - 1, 1));
    }
    // The mask supplies the outer curve. Bake one mirrored inner cutout per supported display radius.
    for (let radius = 2; radius <= 16; radius++) {
        const center = radius - size / 2;
        write("Corner" + radius, (x, y) => !disk(x - center, y - center, radius - 1));
    }
    write("Dot", (x, y) => disk(x, y, 15));
    write("Close", (x, y) => line(x, y, -9, -9, 9, 9, 1.65) || line(x, y, -9, 9, 9, -9, 1.65));
    write("Search", (x, y) => (disk(x + 2.8, y + 2.8, 9) && !disk(x + 2.8, y + 2.8, 6.4))
        || line(x, y, 3.2, 3.2, 12, 12, 1.5));
    write("Grip", (x, y) => [-7, 0, 7].some(row => disk(Math.abs(x) - 4, y - row, 2)));
    write("Gear", (x, y) => {
        if (disk(x, y, 5.3)) return false;
        const tooth = Math.cos(8 * Math.atan2(y, x)) > 0.20;
        return disk(x, y, tooth ? 14 : 10.7);
    });
}
