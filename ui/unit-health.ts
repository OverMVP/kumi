import { createElement, type NativeIntrinsicElements, type ElementRef } from "../src/elements";
import { currentScope, watch } from "../src/reactive-scope";
import { renderHealthReading, renderUnitHealthTextSlot } from "../wow/unit-health-text";
import type { UnitHealthSource } from "../wow/unit";
import { attachMediaReads, finishLeaf, leafProps, markMediaReads } from "./native-leaf";

export interface UnitHealthProps extends Omit<
    NativeIntrinsicElements["statusbar"],
    "min" | "max" | "value" | "resetKey"
> {
    readonly unit: Pick<UnitHealthSource, "health" | "maxHealth" | "resetKey">;
}

/** One native bar. Layout, texture, masks and optional smoothing belong to the caller. */
export function UnitHealth(input: UnitHealthProps) {
    return healthBar(input);
}

/** @internal Named SDK import, with fresh JSX props. */
export function jsxUnitHealth(component: typeof UnitHealth, input: UnitHealthProps, plain: boolean) {
    if (component !== UnitHealth) return createElement(component, input);
    const mark = markMediaReads();
    return attachMediaReads(healthBar(input, plain), mark);
}

function healthBar(input: UnitHealthProps, plain?: boolean) {
    const { unit } = input;
    const bar: Partial<NativeIntrinsicElements["statusbar"]> = leafProps(input, "unit", plain);
    bar.min = 0;
    bar.max = unit.maxHealth;
    bar.value = unit.health;
    bar.resetKey = unit.resetKey;
    return finishLeaf("statusbar", bar as NativeIntrinsicElements["statusbar"], plain);
}

export interface UnitHealthTextProps extends Omit<
    NativeIntrinsicElements["text"],
    "children" | "value" | "nativeTextFormat"
> {
    readonly unit: UnitHealthSource;
    readonly format: "value" | "percent";
    readonly percentFormat?: string;
    enabled?(this: void): boolean;
}

export interface HealthTextBinding {
    readonly health: UnitHealthSource["health"];
    readonly maxHealth: UnitHealthSource["maxHealth"];
    readonly revision?: UnitHealthSource["resetKey"];
    token(this: void): string | undefined;
    mode(this: void): "value" | "percent" | "hidden";
    readonly percentFormat?: string;
}

/** Bind an existing text region to a fixed or recycled unit without a second health read. */
export function useHealthText(source: HealthTextBinding, ref?: ElementRef<"text">): ElementRef<"text"> {
    const scope = currentScope();
    let region: Parameters<ElementRef<"text">>[0];
    function read(this: void) {
        const mode = source.mode();
        if (mode === "hidden" || source.token() === undefined) return "hidden";
        void source.health.value;
        if (mode === "percent") {
            void source.maxHealth.value;
            void source.revision?.value;
        }
        return mode;
    }
    function draw(this: void, mode: ReturnType<typeof read>) {
        if (region === undefined) return;
        const token = mode === "hidden" ? undefined : source.token();
        const result =
            token === undefined
                ? renderUnitHealthTextSlot(region, "", "off")
                : mode === "value"
                  ? renderHealthReading(region, source.health.value)
                  : renderUnitHealthTextSlot(region, token, "percent", source.percentFormat);
        if (!result.ok) scope?.report(result);
    }
    watch(read, draw, { equals: false, label: "Health text" });
    return (text) => {
        region = text;
        if (text !== undefined) draw(read());
        ref?.(text);
    };
}

/** One native FontString. Disabled slots release their dependencies on the readings. */
export function UnitHealthText(input: UnitHealthTextProps) {
    return healthText(input);
}

/** @internal Same native label and region lifetime, fresh JSX properties only. */
export function jsxUnitHealthText(component: typeof UnitHealthText, input: UnitHealthTextProps, plain: boolean) {
    if (component !== UnitHealthText) return createElement(component, input);
    const mark = markMediaReads();
    return attachMediaReads(healthText(input, plain), mark);
}

function healthText(input: UnitHealthTextProps, plain?: boolean) {
    const { unit, format, enabled, percentFormat, ref } = input;
    const props = leafProps(input, "unit", plain, "format", "enabled", "percentFormat");
    const label: NativeIntrinsicElements["text"] = props;
    label.value = "";
    label.ref = useHealthText(
        {
            health: unit.health,
            maxHealth: unit.maxHealth,
            revision: unit.resetKey,
            token: () => (unit.visible.value ? unit.token : undefined),
            mode: () => (enabled?.() === false ? "hidden" : format),
            percentFormat,
        },
        ref,
    );
    return finishLeaf("text", label, plain);
}
