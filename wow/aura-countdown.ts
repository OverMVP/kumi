import type {
    Cooldown, Data_DurationTextBindingColorOptions, Data_NumericRuleFormatBreakpoint, Data_NumericRuleFormatComponent,
    LuaColorCurveObjectAPI, NumericFormatterAPI,
} from "@kumi/wow-generated";
import { fail, ok, type Result } from "../src/result";
import type { FontString, FrameParent } from "./frames";
import { luaString } from "./lua-string";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { protect } from "./protect";

type CountdownStyle = "abbreviated" | "compact" | "minutes" | "seconds";
type Countdown = Partial<Pick<Cooldown, "SetCountdownFormatter">>;
// The client inherits the breakpoint rounding when its component omits the override.
type Rule = Omit<Data_NumericRuleFormatBreakpoint, "components"> & {
    components?: (Omit<Data_NumericRuleFormatComponent, "rounding"> & Partial<Pick<Data_NumericRuleFormatComponent, "rounding">>)[];
};
type Formatter = NumericFormatterAPI & { SetBreakpoints(this: object, rules: Rule[]): void };

declare function tonumber(this: void, value: unknown): number | undefined;

const formatters: Record<CountdownStyle, Partial<Record<number, NumericFormatterAPI>>> = {
    abbreviated: {},
    compact: {},
    minutes: {},
    seconds: {},
};

function abbreviatedRules(roundSeconds: Rule["rounding"], roundLargerUnits: Rule["rounding"]): Rule[] {
    return [
        { threshold: 0, format: "%d", rounding: roundSeconds, step: 1 },
        { threshold: 60, format: "%dM", rounding: roundLargerUnits, step: 60, components: [{ div: 60 }] },
        { threshold: 3600, format: "%dH", rounding: roundLargerUnits, step: 3600, components: [{ div: 3600 }] },
        { threshold: 86400, format: "%dD", rounding: roundLargerUnits, step: 86400, components: [{ div: 86400 }] },
    ];
}

function createRuleFormatter(rules: Rule[]): NumericFormatterAPI | undefined {
    const create = rawField<(this: void) => Formatter | undefined>(api.C_StringUtil, "CreateNumericRuleFormatter");
    if (typeof create !== "function") return undefined;

    const created = protect(() => {
        const formatter = create();
        if (typeof formatter?.SetBreakpoints !== "function") return undefined;
        formatter.SetBreakpoints(rules);
        return formatter;
    });
    return created.ok ? created.value : undefined;
}

function countdownFormatter(decimals?: number, style?: string): NumericFormatterAPI | undefined {
    const value = tonumber(reveal(decimals)) ?? 0;
    const mode = reveal(style);
    const format: CountdownStyle = mode === "abbreviated" || mode === "minutes" || mode === "seconds" ? mode : "compact";
    const precision = format === "abbreviated" || Number.isNaN(value) ? 0 : Math.max(0, Math.min(2, Math.floor(value)));
    const byPrecision = formatters[format];
    const cached = byPrecision[precision];
    if (cached !== undefined) return cached;

    const rounding = api.Enum?.NumericRuleFormatRounding;
    if (format === "abbreviated") {
        if (rounding?.Down === undefined || rounding.Up === undefined) return undefined;
        const formatter = createRuleFormatter(abbreviatedRules(rounding.Down, rounding.Up));
        if (formatter !== undefined) byPrecision[precision] = formatter;
        return formatter;
    }
    if (rounding?.Up === undefined || rounding.Nearest === undefined) return undefined;

    const rules: Rule[] = [{
        threshold: 0,
        format: "%." + precision + "f",
        rounding: precision === 0 ? rounding.Up : rounding.Nearest,
        step: precision === 0 ? 1 : undefined,
    }];
    if (format === "minutes") {
        rules.push({ threshold: 59, format: "%dm", rounding: rounding.Up, step: 1,
            components: [{ div: 60 }] });
    } else if (format === "compact") {
        rules.push({ threshold: 60, format: "%d:%02d", rounding: rounding.Up, step: 1,
            components: [{ div: 60 }, { mod: 60 }] });
    }
    if (format !== "seconds") {
        rules.push({ threshold: 3600, format: "%dh", rounding: rounding.Up, step: 1, components: [{ div: 3600 }] });
        rules.push({ threshold: 86400, format: "%dd", rounding: rounding.Up, step: 1, components: [{ div: 86400 }] });
    }

    const formatter = createRuleFormatter(rules);
    if (formatter !== undefined) byPrecision[precision] = formatter;
    return formatter;
}

/** Set how the client displays a countdown, including restricted aura durations. */
export function setAuraCountdownFormat(cooldown: Countdown, decimals?: number, style?: string): Result<void> {
    return protect(() => {
        if (typeof cooldown.SetCountdownFormatter !== "function") return;
        if (decimals === undefined && style === undefined) {
            cooldown.SetCountdownFormatter(undefined);
            return;
        }

        cooldown.SetCountdownFormatter(countdownFormatter(decimals, style));
    });
}

type WarningColor = readonly [number, number, number];
type ColorCurve = LuaColorCurveObjectAPI & { SetType(this: object, kind: number): void };
type DurationBinding = { textFormatter?: NumericFormatterAPI; textColor?: Data_DurationTextBindingColorOptions };
type DurationButton = FrameParent & { SetDurationText?(this: object, text: FontString, options: DurationBinding): void };
type StackButton = { SetApplicationCount?(this: object, text: FontString, options?: { formatter: NumericFormatterAPI }): void };

export interface AuraDurationTextOptions {
    decimals?: number;
    format?: string;
    warningSeconds?: number;
    warningColor?: WarningColor;
}

export interface AuraStackTextOptions {
    /** Leave the native label blank below this application count. */
    minimum?: number;
    showSingle?: boolean;
    warningThreshold?: number;
    warningColor?: WarningColor;
}

const defaultWarningColor: WarningColor = [1, 0.25, 0.25];
const warningCurves: Partial<Record<string, ColorCurve>> = {};
const stackFormatters: Partial<Record<string, NumericFormatterAPI>> = {};

function getWarningColor(color: WarningColor | undefined): WarningColor {
    const rgb = reveal(color);
    if (rgb === undefined) return defaultWarningColor;
    const [r, g, b] = rgb;
    const red = reveal(r), green = reveal(g), blue = reveal(b);
    if (red === undefined || green === undefined || blue === undefined) return defaultWarningColor;
    if (!Number.isFinite(red) || !Number.isFinite(green) || !Number.isFinite(blue)) return defaultWarningColor;
    return [red, green, blue];
}

function warningCurve(seconds: number, color: WarningColor): ColorCurve | undefined {
    const create = api.C_CurveUtil?.CreateColorCurve;
    const createColor = rawField<(this: void, red: number, green: number, blue: number, alpha: number) => unknown>(api, "CreateColor");
    const curveTypes = api.Enum?.LuaCurveType;
    const step = curveTypes?.Step;
    if (create === undefined || createColor === undefined || step === undefined) return undefined;
    const [r, g, b] = color;
    const key = seconds + ":" + r + "," + g + "," + b;
    const cached = warningCurves[key];
    if (cached !== undefined) return cached;
    const result = protect(() => {
        const curve = create() as ColorCurve;
        curve.SetType(step);
        curve.AddPoint(0, createColor(r, g, b, 1));
        curve.AddPoint(seconds + 0.001, createColor(1, 1, 1, 1));
        return curve;
    });
    if (!result.ok) return undefined;
    warningCurves[key] = result.value;
    return result.value;
}

/** Let a native aura button write its remaining duration into a text region. */
export function bindAuraDurationText(button: DurationButton, text: FontString, {
    decimals, format, warningSeconds, warningColor,
}: AuraDurationTextOptions = {}): Result<void> {
    const bind = button.SetDurationText;
    if (bind === undefined) return fail("Aura button does not accept duration text");
    const seconds = tonumber(reveal(warningSeconds)) ?? 0;
    const properties = api.Enum?.DurationTextBindingProperty;
    const property = properties?.RemainingDuration;
    const curve = property !== undefined && Number.isFinite(seconds) && seconds > 0
        ? warningCurve(seconds, getWarningColor(warningColor))
        : undefined;
    const result = protect(() => bind.call(button, text, {
        textFormatter: countdownFormatter(decimals, format),
        textColor: property !== undefined && curve !== undefined ? { curve, property } : undefined,
    }));
    return result.ok ? result : protect(() => bind.call(button, text, {}));
}

function stackFormatter(minimum: number, threshold: number, color: WarningColor): NumericFormatterAPI | undefined {
    const [r, g, b] = color;
    const key = String(minimum) + ":" + threshold + ":" + r + "," + g + "," + b;
    const cached = stackFormatters[key];
    if (cached !== undefined) return cached;
    const roundings = api.Enum?.NumericRuleFormatRounding;
    const rounding = roundings?.Down;
    if (rounding === undefined) return undefined;

    const first = { threshold: minimum, format: "%d", rounding, step: 1 };
    const rules: Rule[] = [{ threshold: 0, format: "", rounding }, first];
    if (threshold > 0) {
        const hex = luaString.format("%02x%02x%02x", Math.floor(r * 255 + 0.5), Math.floor(g * 255 + 0.5), Math.floor(b * 255 + 0.5));
        const format = "|cff" + hex + "%d|r";
        const warning = Math.max(first.threshold, threshold);
        if (warning === first.threshold) first.format = format;
        else rules.push({ threshold: warning, format, rounding, step: 1 });
    }
    const formatter = createRuleFormatter(rules);
    if (formatter !== undefined) stackFormatters[key] = formatter;
    return formatter;
}

/** Let a native aura button write its application count into a text region. */
export function bindAuraStackText(button: StackButton, text: FontString, {
    minimum, showSingle, warningThreshold, warningColor,
}: AuraStackTextOptions = {}): Result<void> {
    const bind = button.SetApplicationCount;
    if (bind === undefined) return fail("Aura button does not accept stack text");
    const threshold = tonumber(reveal(warningThreshold)) ?? 0;
    const warning = Number.isFinite(threshold) ? Math.max(0, Math.floor(threshold)) : 0;
    const showOne = reveal(showSingle) === true;
    const requested = tonumber(reveal(minimum)) ?? 0;
    const floor = Number.isFinite(requested) ? Math.max(1, Math.floor(requested)) : 1;
    if (floor === 1 && !showOne && warning === 0) return protect(() => bind.call(button, text));

    const formatter = stackFormatter(Math.max(floor, showOne ? 1 : 2), warning, getWarningColor(warningColor));
    // Never reveal a premature cue if an older client cannot format this optional label.
    if (formatter === undefined) return floor > 1 ? ok(undefined) : protect(() => bind.call(button, text));
    const result = protect(() => bind.call(button, text, { formatter }));
    return result.ok || floor > 1 ? ok(undefined) : protect(() => bind.call(button, text));
}
