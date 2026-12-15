import { createElement, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { attachMediaReads, fallbackLeaf, finishLeaf, leafProps, markMediaReads } from "./native-leaf";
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
function icon(input: ActionIconProps, plain?: boolean) {
    const { action } = input;
    const props: Partial<NativeIntrinsicElements["texture"]> = leafProps(input, "action", plain);
    props.src = actionBindings.icon(action);
    return finishLeaf("texture", props as NativeIntrinsicElements["texture"], plain);
}
function timer(input: ActionTimerProps, kind: "cooldown" | "recharge", plain?: boolean) {
    const { action } = input;
    const props: NativeIntrinsicElements["cooldown"] = leafProps(input, "action", plain);
    props.value = kind === "cooldown" ? actionBindings.cooldown(action) : actionBindings.recharge(action);
    return finishLeaf("cooldown", props, plain);
}
function text(input: ActionTextProps, kind: "count" | "label", plain?: boolean) {
    const { action } = input;
    const props: NativeIntrinsicElements["text"] = leafProps(input, "action", plain);
    props.value = kind === "label" ? actionBindings.label(action) : actionBindings.count(action);
    return finishLeaf("text", props, plain);
}
function key(input: ActionKeyProps, plain?: boolean) {
    const { command, keyText } = input;
    const props: NativeIntrinsicElements["text"] = leafProps(input, "command", plain, "keyText");
    props.value = actionBindings.key(command, keyText);
    return finishLeaf("text", props, plain);
}

function Icon(this: void, input: ActionIconProps) { return icon(input); }
function Key(this: void, input: ActionKeyProps) { return key(input); }
const Cooldown = (input: ActionTimerProps) => timer(input, "cooldown");
const Recharge = (input: ActionTimerProps) => timer(input, "recharge");
const Count = (input: ActionTextProps) => text(input, "count");
const Label = (input: ActionTextProps) => text(input, "label");
export const ActionButton = { Root, Icon, Key, Cooldown, Recharge, Count, Label };

/** @internal Fresh JSX props only. Compare the original function, including after a member was replaced. */
export function jsxActionPart(component: unknown, props: ActionIconProps | ActionTimerProps | ActionTextProps | ActionKeyProps, plain: boolean) {
    const mark = markMediaReads();
    if (component === Icon) return attachMediaReads(icon(props as ActionIconProps, plain), mark);
    if (component === Key) return attachMediaReads(key(props as ActionKeyProps, plain), mark);
    if (component === Cooldown) return attachMediaReads(timer(props as ActionTimerProps, "cooldown", plain), mark);
    if (component === Recharge) return attachMediaReads(timer(props as ActionTimerProps, "recharge", plain), mark);
    if (component === Count) return attachMediaReads(text(props as ActionTextProps, "count", plain), mark);
    if (component === Label) return attachMediaReads(text(props as ActionTextProps, "label", plain), mark);
    return fallbackLeaf(component, props);
}
