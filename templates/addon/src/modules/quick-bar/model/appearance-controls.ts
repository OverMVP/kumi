import { APPEARANCE_RANGES } from "../domain/appearance";

export const APPEARANCE_FIELDS = {
    count: { label: "Slots", ...APPEARANCE_RANGES.count },
    size: { label: "Icon size", ...APPEARANCE_RANGES.size },
    opacity: { label: "Opacity", suffix: "%", ...APPEARANCE_RANGES.opacity },
    vertical: { label: "Orientation", horizontalLabel: "Horizontal", verticalLabel: "Vertical" },
    reducedMotion: { label: "Reduce motion" },
} as const;

export const APPEARANCE_TEXT = {
    locked: "Editing resumes after combat.",
    saved: "Changes saved",
    reset: "Reset",
} as const;
