import { createElement, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { derived } from "../src/reactivity";
import type { ActionButtonState } from "../wow/action-state";

/** Reuse the same lazy readings with a custom surface, without mounting an SDK part. */
export const actionBindings = {
    icon: (action: ActionButtonState) => derived(() => action.visual.texture),
    count: (action: ActionButtonState) => derived(() => action.countText),
    label: (action: ActionButtonState) => derived(() => action.visual.label),
    cooldown: (action: ActionButtonState) => derived(() => action.cooldown),
    recharge: (action: ActionButtonState) => derived(() => action.recharge),
    key: (command: ActionKeyProps["command"], keyText: ActionKeyProps["keyText"], enabled?: (this: void) => boolean) =>
        derived(() => enabled?.() === false ? "" : keyText(typeof command === "string" ? command : command())),
};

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
    props.src = actionBindings.icon(action);
    return createElement("texture", props as NativeIntrinsicElements["texture"]);
}
function timer(input: ActionTimerProps, kind: "cooldown" | "recharge") {
    const { action, ...rest } = input as OwnedRecord<ActionTimerProps>;
    const props: NativeIntrinsicElements["cooldown"] = rest;
    props.value = kind === "cooldown" ? actionBindings.cooldown(action) : actionBindings.recharge(action);
    return createElement("cooldown", props);
}
function text(input: ActionTextProps, kind: "count" | "label") {
    const { action, ...rest } = input as OwnedRecord<ActionTextProps>;
    const props: NativeIntrinsicElements["text"] = rest;
    props.value = kind === "label" ? actionBindings.label(action) : actionBindings.count(action);
    return createElement("text", props);
}
function Key(this: void, input: ActionKeyProps) {
    const { command, keyText, ...rest } = input as OwnedRecord<ActionKeyProps>;
    const props: NativeIntrinsicElements["text"] = rest;
    props.value = actionBindings.key(command, keyText);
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
