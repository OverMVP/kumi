import type { OwnedRecord } from "../src/owned-collections";
import { createElement, type NativeIntrinsicElements, type ElementRef } from "../src/elements";
import { watch } from "../src/reactive-scope";
import { derived } from "../src/reactivity";
import { paintRaidMarker, raidMarkerTexture } from "../wow/raid-marker";
import type { UnitModel } from "../wow/unit";
import { useUnitPower } from "../wow/unit-power";
import { paintUnitName, useUnitName } from "../wow/unit-name";
import { paintUnitPortrait, useUnitPortrait, useUnitRaidMarker } from "../wow/unit-art";

export interface UnitPowerProps extends Omit<
    NativeIntrinsicElements["statusbar"],
    "min" | "max" | "value" | "resetKey"
> {
    readonly unit: UnitModel;
}

export function UnitPower(input: UnitPowerProps) {
    const { unit, ...props } = input as OwnedRecord<UnitPowerProps>;
    const resource = useUnitPower(unit);
    const bar: Partial<NativeIntrinsicElements["statusbar"]> = props;
    bar.min = 0;
    bar.max = resource.maxPower;
    bar.value = resource.power;
    bar.resetKey = resource.resetKey;
    return createElement("statusbar", bar as NativeIntrinsicElements["statusbar"]);
}

export interface UnitPowerTextProps extends Omit<NativeIntrinsicElements["text"], "children" | "value"> {
    readonly unit: UnitModel;
    enabled?(this: void): boolean;
    format?(this: void, value: number): string;
}

/** Custom formatters only receive readable numbers. The bar still accepts opaque readings. */
export function UnitPowerText(input: UnitPowerTextProps) {
    const { unit, enabled, format, ...props } = input as OwnedRecord<UnitPowerTextProps>;
    const resource = useUnitPower(unit);
    const label: NativeIntrinsicElements["text"] = props;
    label.value = derived(() => {
        if (enabled?.() === false || !resource.hasPower.value) return "";
        const value = resource.power.value;
        if (typeof value !== "number") return "";
        return format === undefined ? String(value) : format(value);
    });
    return createElement("text", label);
}

export interface UnitNameProps extends Omit<
    NativeIntrinsicElements["text"],
    "children" | "value" | "nativeTextFormat"
> {
    readonly unit: UnitModel;
    readonly surname?: boolean | ((this: void) => boolean);
}

export function UnitName(input: UnitNameProps) {
    const { unit, surname, ref, ...props } = input as OwnedRecord<UnitNameProps>;
    const names = useUnitName(unit);
    let text: Parameters<ElementRef<"text">>[0];
    const full = () => (typeof surname === "function" ? surname() : surname === true);
    function draw(this: void, withSurname: boolean) {
        if (text !== undefined) paintUnitName(text, names.value, withSurname);
    }
    watch(
        () => {
            void names.value;
            return full();
        },
        draw,
        { equals: false, label: "Unit name" },
    );
    const label: NativeIntrinsicElements["text"] = props;
    label.value = "";
    label.ref = (value) => {
        text = value;
        if (value !== undefined) draw(full());
        ref?.(value);
    };
    return createElement("text", label);
}

export interface UnitPortraitProps extends Omit<NativeIntrinsicElements["texture"], "src"> {
    readonly unit: UnitModel;
    enabled?(this: void): boolean;
    /** Extra invalidation, for example when custom masks finish loading. */
    redrawKey?(this: void): unknown;
}

export function UnitPortrait(input: UnitPortraitProps) {
    const { unit, enabled, redrawKey, ref, ...props } = input as OwnedRecord<UnitPortraitProps>;
    const revision = useUnitPortrait(unit);
    let texture: Parameters<ElementRef<"image">>[0];
    function draw(this: void) {
        if (texture !== undefined)
            paintUnitPortrait(enabled?.() !== false && unit.visible.value ? unit.token : undefined, texture);
    }
    watch(
        () => {
            if (enabled?.() === false) return;
            void revision.value;
            redrawKey?.();
        },
        draw,
        { equals: false, label: "Portrait texture" },
    );
    const region: Partial<NativeIntrinsicElements["texture"]> = props;
    region.src = undefined;
    region.ref = (value) => {
        texture = value;
        ref?.(value);
        draw();
    };
    return createElement("texture", region as NativeIntrinsicElements["texture"]);
}

export interface UnitRaidMarkerProps extends Omit<NativeIntrinsicElements["texture"], "src" | "shown" | "texCoords"> {
    readonly unit: UnitModel;
    enabled?(this: void): boolean;
}

export function UnitRaidMarker(input: UnitRaidMarkerProps) {
    const { unit, enabled, ref, ...props } = input as OwnedRecord<UnitRaidMarkerProps>;
    const marker = useUnitRaidMarker(unit);
    let texture: Parameters<ElementRef<"image">>[0];
    function draw(this: void, show: boolean) {
        if (texture === undefined) return;
        if (show) paintRaidMarker(texture, marker.value);
        else texture.Hide();
    }
    function read(this: void) {
        if (enabled?.() === false) return false;
        void marker.value;
        return true;
    }
    watch(read, draw, { equals: false, label: "Raid marker" });
    const region: Partial<NativeIntrinsicElements["texture"]> = props;
    region.src = raidMarkerTexture;
    region.shown = false;
    region.ref = (value) => {
        texture = value;
        if (value !== undefined) draw(read());
        ref?.(value);
    };
    return createElement("texture", region as NativeIntrinsicElements["texture"]);
}
