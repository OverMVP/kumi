import { createElement, type ElementRef, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import type { CastBarBinding } from "../wow/cast-presentation";

interface Part {
    readonly cast: CastBarBinding;
}

export type CastProgressProps = Part &
    Omit<NativeIntrinsicElements["statusbar"], "min" | "max" | "value" | "resetKey" | "smooth" | "smoothRange">;
export type CastLabelProps = Part & Omit<NativeIntrinsicElements["text"], "children" | "value" | "nativeTextFormat">;
export type CastIconProps = Part & Omit<NativeIntrinsicElements["texture"], "src">;

function forward<K extends string>(bind: ElementRef<K>, ref?: ElementRef<K>): ElementRef<K> {
    if (ref === undefined) return bind;
    return (value) => {
        bind(value);
        ref(value);
    };
}

function meter(input: CastProgressProps, kind: "progress" | "result" | "latency") {
    const { cast, ref, ...props } = input as OwnedRecord<CastProgressProps>;
    const bar: Partial<NativeIntrinsicElements["statusbar"]> = props;
    bar.min = 0;
    bar.max = 1;
    bar.value = kind === "latency" ? cast.latencyFraction : 0;
    bar.ref = forward<"statusbar">(cast[kind], ref);
    return createElement("statusbar", bar as NativeIntrinsicElements["statusbar"]);
}

function label(input: CastLabelProps, kind: "name" | "time") {
    const { cast, ref, ...props } = input as OwnedRecord<CastLabelProps>;
    const text: NativeIntrinsicElements["text"] = props;
    text.value = "";
    text.ref = forward<"text">(cast[kind], ref);
    return createElement("text", text);
}

function Icon(this: void, input: CastIconProps) {
    const { cast, ref, ...props } = input as OwnedRecord<CastIconProps>;
    const texture: Partial<NativeIntrinsicElements["texture"]> = props;
    texture.src = undefined;
    texture.ref = forward<"image">(cast.icon, ref);
    return createElement("texture", texture as NativeIntrinsicElements["texture"]);
}

/** Style and position each native part independently. Only Progress drives the clock. */
export const CastBar = {
    Progress: (input: CastProgressProps) => meter(input, "progress"),
    Result: (input: CastProgressProps) => meter(input, "result"),
    Latency: (input: CastProgressProps) => meter(input, "latency"),
    Name: (input: CastLabelProps) => label(input, "name"),
    Time: (input: CastLabelProps) => label(input, "time"),
    Icon,
};
