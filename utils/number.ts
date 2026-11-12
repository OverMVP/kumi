export function isFiniteNumber(this: void, value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

export function clamp(this: void, value: number, minimum: number, maximum: number): number {
    if (value < minimum) return minimum;
    if (value > maximum) return maximum;
    return value;
}
