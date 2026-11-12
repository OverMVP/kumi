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
