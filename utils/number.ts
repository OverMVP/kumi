export function isFiniteNumber(this: void, value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

export function clamp(this: void, value: number, minimum: number, maximum: number): number {
    if (value < minimum) return minimum;
    if (value > maximum) return maximum;
    return value;
}

export function toPercent(this: void, fraction: number): number {
    return Math.round(fraction * 100);
}

export function fromPercent(this: void, percent: number): number {
    return percent / 100;
}
