import { createElement, type ElementRef, type NativeIntrinsicElements } from "../src/elements";
import { attachMediaReads, fallbackLeaf, finishLeaf, leafProps, markMediaReads } from "./native-leaf";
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

function meter(input: CastProgressProps, kind: "progress" | "result" | "latency", plain?: boolean) {
    const { cast, ref } = input;
    const bar: Partial<NativeIntrinsicElements["statusbar"]> = leafProps(input, "cast", plain);
    bar.min = 0;
    bar.max = 1;
    bar.value = kind === "latency" ? cast.latencyFraction : 0;
    bar.ref = forward<"statusbar">(cast[kind], ref);
    return finishLeaf("statusbar", bar as NativeIntrinsicElements["statusbar"], plain);
}

function label(input: CastLabelProps, kind: "name" | "time", plain?: boolean) {
    const { cast, ref } = input;
    const text: NativeIntrinsicElements["text"] = leafProps(input, "cast", plain);
    text.value = "";
    text.ref = forward<"text">(cast[kind], ref);
    return finishLeaf("text", text, plain);
}

function icon(input: CastIconProps, plain?: boolean) {
    const { cast, ref } = input;
    const texture: Partial<NativeIntrinsicElements["texture"]> = leafProps(input, "cast", plain);
    texture.src = undefined;
    texture.ref = forward<"image">(cast.icon, ref);
    return finishLeaf("texture", texture as NativeIntrinsicElements["texture"], plain);
}

/** Style and position each native part independently. Only Progress drives the clock. */
const Progress = (props: CastProgressProps) => meter(props, "progress");
const Result = (props: CastProgressProps) => meter(props, "result");
const Latency = (props: CastProgressProps) => meter(props, "latency");
const Name = (props: CastLabelProps) => label(props, "name");
const Time = (props: CastLabelProps) => label(props, "time");
const Icon = (props: CastIconProps) => icon(props);
export const CastBar = { Progress, Result, Latency, Name, Time, Icon };

/** @internal The input is a private table emitted at the JSX call site. */
export function jsxCastPart(component: unknown, props: CastProgressProps | CastLabelProps | CastIconProps, plain: boolean) {
    const mark = markMediaReads();
    if (component === Progress) return attachMediaReads(meter(props as CastProgressProps, "progress", plain), mark);
    if (component === Result) return attachMediaReads(meter(props as CastProgressProps, "result", plain), mark);
    if (component === Latency) return attachMediaReads(meter(props as CastProgressProps, "latency", plain), mark);
    if (component === Name) return attachMediaReads(label(props as CastLabelProps, "name", plain), mark);
    if (component === Time) return attachMediaReads(label(props as CastLabelProps, "time", plain), mark);
    if (component === Icon) return attachMediaReads(icon(props as CastIconProps, plain), mark);
    return fallbackLeaf(component, props);
}
