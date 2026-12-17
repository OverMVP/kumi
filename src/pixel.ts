export function snapPixel(this: void, value: number, unit: number): number {
    return Math.floor(value / unit + 0.5) * unit;
}
