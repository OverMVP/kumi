import type { Cooldown, Data_NumericRuleFormatBreakpoint, Data_NumericRuleFormatComponent, NumericFormatterAPI } from "@kumi/wow-generated";
import type { Result } from "../src/result";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { protect } from "./protect";

type CountdownStyle = "compact" | "minutes" | "seconds";
type Countdown = Partial<Pick<Cooldown, "SetCountdownFormatter">>;
// The client inherits the breakpoint rounding when its component omits the override.
type Rule = Omit<Data_NumericRuleFormatBreakpoint, "components"> & {
    components?: (Omit<Data_NumericRuleFormatComponent, "rounding"> & Partial<Pick<Data_NumericRuleFormatComponent, "rounding">>)[];
};
type Formatter = NumericFormatterAPI & { SetBreakpoints(this: object, rules: Rule[]): void };

declare function tonumber(this: void, value: unknown): number | undefined;

const formatters: Record<CountdownStyle, Partial<Record<number, NumericFormatterAPI>>> = {
    compact: {},
    minutes: {},
    seconds: {},
};

function getFormatter(decimals: number, style: CountdownStyle): NumericFormatterAPI | undefined {
    const byPrecision = formatters[style];
    const cached = byPrecision[decimals];
    if (cached) return cached;

    const create = rawField<(this: void) => Formatter | undefined>(api.C_StringUtil, "CreateNumericRuleFormatter");
    const rounding = api.Enum?.NumericRuleFormatRounding;
    if (typeof create !== "function" || rounding?.Up === undefined || rounding.Nearest === undefined) return undefined;

    const rules: Rule[] = [{
        threshold: 0,
        format: "%." + decimals + "f",
        rounding: decimals === 0 ? rounding.Up : rounding.Nearest,
        step: decimals === 0 ? 1 : undefined,
    }];
    if (style === "minutes") {
        rules.push({ threshold: 59, format: "%dm", rounding: rounding.Up, step: 1,
            components: [{ div: 60 }] });
    } else if (style === "compact") {
        rules.push({ threshold: 60, format: "%d:%02d", rounding: rounding.Up, step: 1,
            components: [{ div: 60 }, { mod: 60 }] });
    }
    if (style !== "seconds") {
        rules.push(
            { threshold: 3600, format: "%dh", rounding: rounding.Up, step: 1, components: [{ div: 3600 }] },
            { threshold: 86400, format: "%dd", rounding: rounding.Up, step: 1, components: [{ div: 86400 }] },
        );
    }

    const created = protect(() => {
        const formatter = create();
        if (typeof formatter?.SetBreakpoints !== "function") return undefined;
        formatter.SetBreakpoints(rules);
        return formatter;
    });
    if (!created.ok || !created.value) return undefined;
    byPrecision[decimals] = created.value;
    return created.value;
}

/** Set how the client displays a countdown, including restricted aura durations. */
export function setAuraCountdownFormat(cooldown: Countdown, decimals?: number, style?: string): Result<void> {
    return protect(() => {
        if (typeof cooldown.SetCountdownFormatter !== "function") return;
        if (decimals === undefined && style === undefined) {
            cooldown.SetCountdownFormatter(undefined);
            return;
        }

        const value = tonumber(reveal(decimals)) ?? 0;
        const precision = Number.isNaN(value) ? 0 : Math.max(0, Math.min(2, Math.floor(value)));
        const format = style === "minutes" || style === "seconds" ? style : "compact";
        cooldown.SetCountdownFormatter(getFormatter(precision, format));
    });
}
