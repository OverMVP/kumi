import type { OwnedRecord } from "../src/owned-collections";
import { createElement, type NativeIntrinsicElements, type ElementRef } from "../src/elements";
import { currentScope, watch } from "../src/reactive-scope";
import { renderHealthReading, renderUnitHealthTextSlot } from "../wow/unit-health-text";
import type { UnitHealthSource } from "../wow/unit";

export interface UnitHealthProps extends Omit<
    NativeIntrinsicElements["statusbar"],
    "min" | "max" | "value" | "resetKey"
> {
    readonly unit: Pick<UnitHealthSource, "health" | "maxHealth" | "resetKey">;
}

/** One native bar. Layout, texture, masks and optional smoothing belong to the caller. */
export function UnitHealth(input: UnitHealthProps) {
    const { unit, ...props } = input as OwnedRecord<UnitHealthProps>;
    // Rest already made a private copy. Populate it in place once at mount.
    const bar: Partial<NativeIntrinsicElements["statusbar"]> = props;
    bar.min = 0;
    bar.max = unit.maxHealth;
    bar.value = unit.health;
    bar.resetKey = unit.resetKey;
    return createElement("statusbar", bar as NativeIntrinsicElements["statusbar"]);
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

/** One native FontString. Disabled slots release their dependencies on the readings. */
export function UnitHealthText(input: UnitHealthTextProps) {
    const { unit, format, enabled, percentFormat, ref, ...props } = input as OwnedRecord<UnitHealthTextProps>;
    const scope = currentScope();
    let region: Parameters<ElementRef<"text">>[0];
    function active() {
        return enabled?.() !== false && unit.visible.value;
    }
    function draw(this: void, show: boolean) {
        if (region === undefined) return;
        const result = !show
            ? renderUnitHealthTextSlot(region, unit.token, "off")
            : format === "value"
              ? renderHealthReading(region, unit.health.value)
              : renderUnitHealthTextSlot(region, unit.token, "percent", percentFormat);
        if (!result.ok) scope?.report(result);
    }
    watch(
        () => {
            if (!active()) return false;
            void unit.health.value;
            if (format === "percent") {
                void unit.maxHealth.value;
                void unit.resetKey.value;
            }
            return true;
        },
        draw,
        { equals: false, label: format === "value" ? "Health value" : "Health percent" },
    );
    const mount: ElementRef<"text"> = (text) => {
        region = text;
        if (text !== undefined) draw(active());
        ref?.(text);
    };
    const label: NativeIntrinsicElements["text"] = props;
    label.value = "";
    label.ref = mount;
    return createElement("text", label);
}
