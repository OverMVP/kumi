export const frameStrata = ["WORLD", "BACKGROUND", "LOW", "MEDIUM", "HIGH", "DIALOG", "FULLSCREEN", "FULLSCREEN_DIALOG", "TOOLTIP"] as const;

export type FrameStrata = typeof frameStrata[number];

export const maximumFrameLevel = 10000;
