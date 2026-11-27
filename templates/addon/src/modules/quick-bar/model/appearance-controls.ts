import type { FormIssue } from "@kumi/form";
import { APPEARANCE_RANGES, type Appearance } from "../domain/appearance";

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

const RANGE_FIELDS = ["count", "size", "opacity"] as const;

export function validateAppearance(this: void, values: Readonly<Appearance>): readonly FormIssue[] {
    const issues: FormIssue[] = [];
    for (const name of RANGE_FIELDS) {
        const { min, max, label } = APPEARANCE_FIELDS[name];
        const value = values[name];
        if (!Number.isInteger(value) || value < min || value > max) {
            issues.push({ path: [name], message: label + " must be between " + min + " and " + max + "." });
        }
    }
    return issues;
}
