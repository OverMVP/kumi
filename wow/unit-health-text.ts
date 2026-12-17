import type { StatusBarValue } from "../src/elements";
import { fail, type Result } from "../src/result";
import type { FontString } from "./frames";
import { api, reveal, type SecretValue } from "./native";
import { protectNative, protectWrite } from "./protect";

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
type AbbreviateHealth = (this: void, health: ReturnType<typeof api.UnitHealth>) =>
    string | SecretValue<string>;

function clear(text: HealthTextRegion) { text.SetText(""); }

function paintReading(text: HealthTextRegion, reading: StatusBarValue) {
    const raw = typeof reading === "number" ? reading : reading.nativeValue;
    text.SetText((api.AbbreviateNumbers as AbbreviateHealth)(raw as ReturnType<typeof api.UnitHealth>));
}

/** Reuse the status bar's sample, including an opaque client number. */
export function renderHealthReading(this: void, text: HealthTextRegion, reading: StatusBarValue): Result<void> {
    const result = protectWrite(paintReading, text, reading);
    if (!result.ok) protectNative(clear, text);
    return result;
}

/** @noalloc */
function paintValue(text: HealthTextRegion, unit: string) {
    const abbreviate = api.AbbreviateNumbers as AbbreviateHealth;
    text.SetText(abbreviate(api.UnitHealth(unit)));
}

/** @noalloc */
function paintPercent(text: HealthTextRegion, unit: string, format: string, scale: NonNullable<Parameters<typeof api.UnitHealthPercent>[2]>) {
    text.SetFormattedText(format, api.UnitHealthPercent(unit, true, scale));
}

/** @noalloc */
function renderPercent(text: HealthTextRegion, unit: string, format: string): Result<void> {
    const scale = reveal(api.CurveConstants?.ScaleTo100);
    if (scale === undefined) return fail("The native health percent scale is unavailable");
    return protectWrite(paintPercent, text, unit, format, scale);
}

/** @noalloc */
export function renderUnitHealthTextSlot(this: void, text: HealthTextRegion, unit: string,
    mode: Exclude<UnitHealthTextMode, "both">, format = "%.0f%%"): Result<void> {
    if (mode === "off") return protectWrite(clear, text);
    const result = mode === "value"
        ? protectWrite(paintValue, text, unit)
        : renderPercent(text, unit, format);
    if (!result.ok) protectNative(clear, text);
    return result;
}

/**
 * Draw health text in two caller-owned font strings without reading restricted health values.
 * @noalloc
 */
export function renderUnitHealthText({ unit, primary, secondary, mode, percentFormat = "%.1f%%" }: UnitHealthTextOptions): Result<void> {
    const readableMode = reveal(mode);
    const mainMode = readableMode === "both" || readableMode === "value" ? "value"
        : readableMode === "percent" ? "percent" : "off";
    const first = renderUnitHealthTextSlot(primary, unit, mainMode, percentFormat);
    const second = renderUnitHealthTextSlot(secondary, unit, readableMode === "both" ? "percent" : "off", percentFormat);
    return first.ok ? second : first;
}
