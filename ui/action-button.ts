import { createElement, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { derived } from "../src/reactivity";
import type { ActionButtonState } from "../wow/action-state";

interface Part {
    readonly action: ActionButtonState;
}
export type ActionRootProps = Omit<
    NativeIntrinsicElements["button"],
    "secureActionSlot" | "secureAction" | "secureUnit" | "secureMacro" | "secureClickTarget"
> & {
    readonly slot: NonNullable<NativeIntrinsicElements["button"]["secureActionSlot"]>;
};
export type ActionIconProps = Part & Omit<NativeIntrinsicElements["texture"], "src">;
export type ActionTimerProps = Part & Omit<NativeIntrinsicElements["cooldown"], "value">;
export type ActionTextProps = Part & Omit<NativeIntrinsicElements["text"], "value" | "children" | "nativeTextFormat">;
export type ActionKeyProps = Omit<ActionTextProps, "action"> & {
    readonly command: string | ((this: void) => string | undefined);
    keyText(this: void, command: string | undefined): string;
};

function Root(this: void, input: ActionRootProps) {
    const { slot, ...rest } = input as OwnedRecord<ActionRootProps>;
    const props: NativeIntrinsicElements["button"] = rest;
    props.unstyled = true;
    props.secureActionSlot = slot;
    return createElement("button", props);
}
function Icon(this: void, input: ActionIconProps) {
    const { action, ...rest } = input as OwnedRecord<ActionIconProps>;
    const props: Partial<NativeIntrinsicElements["texture"]> = rest;
    props.src = derived(() => action.visual.texture);
    return createElement("texture", props as NativeIntrinsicElements["texture"]);
}
function timer(input: ActionTimerProps, kind: "cooldown" | "recharge") {
    const { action, ...rest } = input as OwnedRecord<ActionTimerProps>;
    const props: NativeIntrinsicElements["cooldown"] = rest;
    props.value = derived(() => action[kind]);
    return createElement("cooldown", props);
}
function text(input: ActionTextProps, kind: "count" | "label") {
    const { action, ...rest } = input as OwnedRecord<ActionTextProps>;
    const props: NativeIntrinsicElements["text"] = rest;
    props.value = derived(() => (kind === "label" ? action.visual.label : action.countText));
    return createElement("text", props);
}
function Key(this: void, input: ActionKeyProps) {
    const { command, keyText, ...rest } = input as OwnedRecord<ActionKeyProps>;
    const props: NativeIntrinsicElements["text"] = rest;
    props.value = derived(() => keyText(typeof command === "string" ? command : command()));
    return createElement("text", props);
}
export const ActionButton = {
    Root,
    Icon,
    Key,
    Cooldown: (input: ActionTimerProps) => timer(input, "cooldown"),
    Recharge: (input: ActionTimerProps) => timer(input, "recharge"),
    Count: (input: ActionTextProps) => text(input, "count"),
    Label: (input: ActionTextProps) => text(input, "label"),
};
