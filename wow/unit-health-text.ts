import { fail, type Result } from "../src/result";
import type { FontString } from "./frames";
import { api, reveal, type SecretValue } from "./native";
import { protect } from "./protect";

export type UnitHealthTextMode = "off" | "value" | "percent" | "both";

type HealthTextRegion = Pick<FontString, "SetText"> & {
    SetFormattedText(this: object, format: string, percent: ReturnType<typeof api.UnitHealthPercent>): void;
};

export interface UnitHealthTextOptions {
    unit: string;
    primary: HealthTextRegion;
    secondary: HealthTextRegion;
    mode: UnitHealthTextMode;
    percentFormat?: string;
}

// The native formatter accepts the restricted health value and can return restricted text.
const abbreviateHealth = api.AbbreviateNumbers as (this: void, health: ReturnType<typeof api.UnitHealth>) =>
    string | SecretValue<string>;

function renderPercent(text: HealthTextRegion, unit: string, format: string): Result<void> {
    const scale = reveal(api.CurveConstants?.ScaleTo100);
    if (scale === undefined) return fail("The native health percent scale is unavailable");
    return protect(() => text.SetFormattedText(format, api.UnitHealthPercent(unit, true, scale)));
}

export function renderUnitHealthTextSlot(this: void, text: HealthTextRegion, unit: string,
    mode: Exclude<UnitHealthTextMode, "both">, format = "%.0f%%"): Result<void> {
    if (mode === "off") return protect(() => text.SetText(""));
    const result = mode === "value"
        ? protect(() => text.SetText(abbreviateHealth(api.UnitHealth(unit))))
        : renderPercent(text, unit, format);
    if (!result.ok) protect(() => text.SetText(""));
    return result;
}

/** Draw health text in two caller-owned font strings without reading restricted health values. */
export function renderUnitHealthText({ unit, primary, secondary, mode, percentFormat = "%.1f%%" }: UnitHealthTextOptions): Result<void> {
    const readableMode = reveal(mode);
    const mainMode = readableMode === "both" || readableMode === "value" ? "value"
        : readableMode === "percent" ? "percent" : "off";
    const first = renderUnitHealthTextSlot(primary, unit, mainMode, percentFormat);
    const second = renderUnitHealthTextSlot(secondary, unit, readableMode === "both" ? "percent" : "off", percentFormat);
    return first.ok ? second : first;
}
