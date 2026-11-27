export interface Appearance {
    count: number;
    size: number;
    opacity: number;
    vertical: boolean;
    reducedMotion: boolean;
    x: number;
    y: number;
}

export const APPEARANCE_RANGES = {
    count: { min: 1, max: 10 },
    size: { min: 26, max: 54 },
    opacity: { min: 30, max: 100 },
} as const;

export const DEFAULT_APPEARANCE: Readonly<Appearance> = { count: 6, size: 40, opacity: 100, vertical: false, reducedMotion: false, x: 0, y: 145 };
const { count: SLOT_COUNT_RANGE, size: ICON_SIZE_RANGE, opacity: OPACITY_RANGE } = APPEARANCE_RANGES;

function bounded(value: number, fallback: number, min: number, max: number): number {
    return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback;
}

export function readSlotCount(value: number): number {
    return bounded(value, DEFAULT_APPEARANCE.count, SLOT_COUNT_RANGE.min, SLOT_COUNT_RANGE.max);
}

export function readAppearance(state: Appearance): Appearance {
    return {
        count: readSlotCount(state.count),
        size: bounded(state.size, DEFAULT_APPEARANCE.size, ICON_SIZE_RANGE.min, ICON_SIZE_RANGE.max),
        opacity: bounded(state.opacity, DEFAULT_APPEARANCE.opacity, OPACITY_RANGE.min, OPACITY_RANGE.max),
        vertical: state.vertical,
        reducedMotion: state.reducedMotion,
        x: bounded(state.x, DEFAULT_APPEARANCE.x, -700, 700),
        y: bounded(state.y, DEFAULT_APPEARANCE.y, 0, 550),
    };
}
