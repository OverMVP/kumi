export interface Appearance {
    count: number;
    size: number;
    opacity: number;
    vertical: boolean;
    reducedMotion: boolean;
    x: number;
    y: number;
}

export const appearanceRanges = {
    count: { min: 1, max: 10 },
    size: { min: 26, max: 54 },
    opacity: { min: 30, max: 100 },
} as const;

const defaults: Appearance = { count: 6, size: 40, opacity: 100, vertical: false, reducedMotion: false, x: 0, y: 145 };
const { count, size, opacity } = appearanceRanges;

function bounded(value: number, fallback: number, min: number, max: number): number {
    return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback;
}

export function appearanceDefaults(): Appearance {
    return { ...defaults };
}

export function readSlotCount(value: number): number {
    return bounded(value, defaults.count, count.min, count.max);
}

export function readAppearance(state: Appearance): Appearance {
    return {
        count: readSlotCount(state.count),
        size: bounded(state.size, defaults.size, size.min, size.max),
        opacity: bounded(state.opacity, defaults.opacity, opacity.min, opacity.max),
        vertical: state.vertical,
        reducedMotion: state.reducedMotion,
        x: bounded(state.x, defaults.x, -700, 700),
        y: bounded(state.y, defaults.y, 0, 550),
    };
}
