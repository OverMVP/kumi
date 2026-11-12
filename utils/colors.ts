/** Color channels in the range used by WoW and normalized CSS conversions. */
export type RGB = [red: number, green: number, blue: number];

export function isRGB(this: void, value: unknown): value is RGB {
    if (typeof value !== "object" || value === null) return false;
    const color = value as readonly unknown[];
    const red = color[0], green = color[1], blue = color[2];
    return typeof red === "number" && Number.isFinite(red)
        && typeof green === "number" && Number.isFinite(green)
        && typeof blue === "number" && Number.isFinite(blue);
}

export function copyRGB(this: void, color: Readonly<RGB>): RGB {
    return [color[0], color[1], color[2]];
}

export function mixRGB(this: void, from: Readonly<RGB>, to: Readonly<RGB>, share: number): RGB {
    return [
        from[0] + (to[0] - from[0]) * share,
        from[1] + (to[1] - from[1]) * share,
        from[2] + (to[2] - from[2]) * share,
    ];
}

const hexDigits = "0123456789abcdef";

function toHexChannel(channel: number): string {
    const normalized = Number.isFinite(channel) ? Math.max(0, Math.min(1, channel)) : 0;
    const byte = Math.round(normalized * 255);
    return hexDigits.charAt(Math.floor(byte / 16)) + hexDigits.charAt(byte % 16);
}

export function rgbToHex(this: void, [red, green, blue]: Readonly<RGB>): string {
    return "#" + toHexChannel(red) + toHexChannel(green) + toHexChannel(blue);
}

export function hexToRGB(this: void, value: string): RGB | undefined {
    const hex = (value.startsWith("#") ? value.slice(1) : value).toLowerCase();
    if (hex.length !== 6) return undefined;
    const channels: RGB = [0, 0, 0];
    for (let index = 0; index < 3; index++) {
        const high = hexDigits.indexOf(hex.charAt(index * 2));
        const low = hexDigits.indexOf(hex.charAt(index * 2 + 1));
        if (high < 0 || low < 0) return undefined;
        channels[index] = (high * 16 + low) / 255;
    }
    return channels;
}
