import type { OwnedReadonlyArray } from "../src/owned-collections";

/** Color channels in the range used by WoW and normalized CSS conversions. */
export type RGB = [red: number, green: number, blue: number];
export type RGBA = [...RGB, alpha: number];

export function isRGB(this: void, value: unknown): value is RGB {
    if (typeof value !== "object" || value === null) return false;
    const color = value as OwnedReadonlyArray<unknown>;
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

function linearChannel(value: number) {
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(red: number, green: number, blue: number) {
    return 0.2126 * linearChannel(red) + 0.7152 * linearChannel(green) + 0.0722 * linearChannel(blue);
}

/** Contrast ratio between two normalized sRGB colors. */
export function contrastRatio(this: void, r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
    const left = luminance(r1, g1, b1);
    const right = luminance(r2, g2, b2);
    return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

export function colorContrast(this: void, first: Readonly<RGB>, second: Readonly<RGB>): number {
    return contrastRatio(first[0], first[1], first[2], second[0], second[1], second[2]);
}

const hexDigits = "0123456789abcdef";

function toHexChannel(channel: number): string {
    const normalized = Number.isFinite(channel) ? Math.max(0, Math.min(1, channel)) : 0;
    const byte = Math.round(normalized * 255);
    return hexDigits.charAt(Math.floor(byte / 16)) + hexDigits.charAt(byte % 16);
}

export function rgbToHex(this: void, color: Readonly<RGB>): string {
    const [red, green, blue] = color;
    return "#" + toHexChannel(red) + toHexChannel(green) + toHexChannel(blue);
}

export function rgbaToHex(this: void, red: number, green: number, blue: number, alpha: number): string {
    const color = rgbToHex([red, green, blue]);
    return alpha === 1 ? color : color + toHexChannel(alpha);
}

/** The channel at `index` of lowercase hex digits, from 0 to 1, or undefined for a non-hex digit. */
function hexChannel(hex: string, index: number): number | undefined {
    const high = hexDigits.indexOf(hex.charAt(index * 2));
    const low = hexDigits.indexOf(hex.charAt(index * 2 + 1));
    return high < 0 || low < 0 ? undefined : (high * 16 + low) / 255;
}

function hexBody(value: string): string {
    return (value.startsWith("#") ? value.slice(1) : value).toLowerCase();
}

export function hexToRGB(this: void, value: string): RGB | undefined {
    const hex = hexBody(value);
    if (hex.length !== 6) return undefined;
    const channels: RGB = [0, 0, 0];
    for (let index = 0; index < 3; index++) {
        const channel = hexChannel(hex, index);
        if (channel === undefined) return undefined;
        channels[index] = channel;
    }
    return channels;
}

/** Reads `#rrggbb` or `#rrggbbaa`. A color without an alpha channel is opaque. */
export function hexToRGBA(this: void, value: string): RGBA | undefined {
    const hex = hexBody(value);
    if (hex.length !== 6 && hex.length !== 8) return undefined;
    const red = hexChannel(hex, 0), green = hexChannel(hex, 1), blue = hexChannel(hex, 2);
    const alpha = hex.length === 8 ? hexChannel(hex, 3) : 1;
    if (red === undefined || green === undefined || blue === undefined || alpha === undefined) return undefined;
    return [red, green, blue, alpha];
}

/** @internal CSS premultiplied sRGB interpolation with the sub-100% alpha multiplier. */
export function mixCssHex(this: void, from: string, to: string, left: number, right: number): string | undefined {
    const first = hexToRGBA(from);
    const second = hexToRGBA(to);
    if (first === undefined || second === undefined) return;
    const a = first[3] * left, b = second[3] * right;
    const sum = a + b;
    if (sum === 0) return "#00000000";
    return rgbaToHex((first[0] * a + second[0] * b) / sum, (first[1] * a + second[1] * b) / sum,
        (first[2] * a + second[2] * b) / sum, sum / Math.max(1, left + right));
}
