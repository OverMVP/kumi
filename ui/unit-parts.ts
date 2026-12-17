import { attachMediaReads, fallbackLeaf, finishLeaf, leafProps, markMediaReads } from "./native-leaf";
import type { NativeIntrinsicElements, UIElement, ElementRef } from "../src/elements";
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
    return unitPower(input);
}

function unitPower(input: UnitPowerProps, plain?: boolean) {
    const { unit } = input;
    const props = leafProps(input, "unit", plain);
    const resource = useUnitPower(unit);
    const bar: Partial<NativeIntrinsicElements["statusbar"]> = props;
    bar.min = 0;
    bar.max = resource.maxPower;
    bar.value = resource.power;
    bar.resetKey = resource.resetKey;
    return finishLeaf("statusbar", bar as NativeIntrinsicElements["statusbar"], plain);
}

export interface UnitPowerTextProps extends Omit<NativeIntrinsicElements["text"], "children" | "value"> {
    readonly unit: UnitModel;
    enabled?(this: void): boolean;
    format?(this: void, value: number): string;
}

/** Custom formatters only receive readable numbers. The bar still accepts opaque readings. */
export function UnitPowerText(input: UnitPowerTextProps) {
    return unitPowerText(input);
}

function unitPowerText(input: UnitPowerTextProps, plain?: boolean) {
    const { unit, enabled, format } = input;
    const props = leafProps(input, "unit", plain, "enabled", "format");
    const resource = useUnitPower(unit);
    const label: NativeIntrinsicElements["text"] = props;
    label.value = derived(() => {
        if (enabled?.() === false || !resource.hasPower.value) return "";
        const value = resource.power.value;
        if (typeof value !== "number") return "";
        return format === undefined ? String(value) : format(value);
    });
    return finishLeaf("text", label, plain);
}

export interface UnitNameProps extends Omit<
    NativeIntrinsicElements["text"],
    "children" | "value" | "nativeTextFormat"
> {
    readonly unit: UnitModel;
    readonly surname?: boolean | ((this: void) => boolean);
}

export function UnitName(input: UnitNameProps) {
    return unitName(input);
}

function unitName(input: UnitNameProps, plain?: boolean) {
    const { unit, surname, ref } = input;
    const props = leafProps(input, "unit", plain, "surname");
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
    return finishLeaf("text", label, plain);
}

export interface UnitPortraitProps extends Omit<NativeIntrinsicElements["texture"], "src"> {
    readonly unit: UnitModel;
    enabled?(this: void): boolean;
    /** Extra invalidation, for example when custom masks finish loading. */
    redrawKey?(this: void): unknown;
}

export function UnitPortrait(input: UnitPortraitProps) {
    return unitPortrait(input);
}

function unitPortrait(input: UnitPortraitProps, plain?: boolean) {
    const { unit, enabled, redrawKey, ref } = input;
    const props = leafProps(input, "unit", plain, "enabled", "redrawKey");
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
    return finishLeaf("texture", region as NativeIntrinsicElements["texture"], plain);
}

export interface UnitRaidMarkerProps extends Omit<NativeIntrinsicElements["texture"], "src" | "shown" | "texCoords"> {
    readonly unit: UnitModel;
    enabled?(this: void): boolean;
}

export function UnitRaidMarker(input: UnitRaidMarkerProps) {
    return unitRaidMarker(input);
}

function unitRaidMarker(input: UnitRaidMarkerProps, plain?: boolean) {
    const { unit, enabled, ref } = input;
    const props = leafProps(input, "unit", plain, "enabled");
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
    return finishLeaf("texture", region as NativeIntrinsicElements["texture"], plain);
}

/** @internal Fresh props from a verified SDK import. */
export function jsxUnitPart(component: unknown, props: UnitPowerProps | UnitPowerTextProps | UnitNameProps | UnitPortraitProps | UnitRaidMarkerProps, plain: boolean): UIElement {
    const mark = markMediaReads();
    if (component === UnitPower) return attachMediaReads(unitPower(props as UnitPowerProps, plain), mark);
    if (component === UnitPowerText) return attachMediaReads(unitPowerText(props as UnitPowerTextProps, plain), mark);
    if (component === UnitName) return attachMediaReads(unitName(props as UnitNameProps, plain), mark);
    if (component === UnitPortrait) return attachMediaReads(unitPortrait(props as UnitPortraitProps, plain), mark);
    if (component === UnitRaidMarker) return attachMediaReads(unitRaidMarker(props as UnitRaidMarkerProps, plain), mark);
    return fallbackLeaf(component, props);
}
