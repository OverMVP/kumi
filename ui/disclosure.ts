import { createElement, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { derived, type ReadonlyRef } from "../src/reactivity";
import { RadioGroup, useRadioGroup, type RadioItem } from "./controls";

type Frame = NativeIntrinsicElements["div"];
type Button = NativeIntrinsicElements["button"];
type Toggle = Omit<Button, "checked" | "onClick" | "unstyled">;
const Root = RadioGroup.Root;

export const useTabs = useRadioGroup;
function Panel(input: Omit<Frame, "shown"> & { item: RadioItem }) {
    const { item, ...rest } = input as OwnedRecord<typeof input>;
    const props: Frame = rest;
    props.shown = item.checked;
    return createElement("div", props);
}
export const Tabs = { Root, List: Root, Trigger: RadioGroup.Item, Panel };

export function useCollapsible(open: ReadonlyRef<boolean>, change: (this: void, next: boolean) => void) {
    function toggle(this: void) {
        change(!open.value);
    }
    return { open, toggle };
}
type Disclosure = ReturnType<typeof useCollapsible>;
function Trigger(input: Toggle & { state: Disclosure }) {
    const { state, ...rest } = input as OwnedRecord<typeof input>;
    const props: Button = rest;
    props.checked = state.open;
    props.onClick = state.toggle;
    props.unstyled = true;
    return createElement("button", props);
}
function Content(input: Omit<Frame, "shown"> & { state: Disclosure }) {
    const { state, ...rest } = input as OwnedRecord<typeof input>;
    const props: Frame = rest;
    props.shown = state.open;
    return createElement("div", props);
}
export const Collapsible = { Root, Trigger, Content };
/** Single selection. For multiple independent sections use one Collapsible per section. */
export function useAccordion<T>(
    value: ReadonlyRef<T | undefined>,
    change: (this: void, next: T | undefined) => void,
    collapsible = true,
) {
    function item(this: void, id: T) {
        return useCollapsible(
            derived(() => value.value === id),
            (next) => {
                if (next) change(id);
                else if (collapsible) change(undefined);
            },
        );
    }
    return { value, item };
}
export const Accordion = { Root, Item: Root, Trigger, Content };

export function useDialog(open: ReadonlyRef<boolean>, onClose?: (this: void) => void) {
    function close(this: void) {
        if (open.value) onClose?.();
    }
    return { open, close, dismissible: onClose !== undefined };
}
type DialogState = ReturnType<typeof useDialog>;
function Overlay(
    input: Omit<Frame, "layerKind" | "onDismiss" | "propagateClicks" | "propagateMotion" | "dismissOn"> & {
        state: DialogState;
        outside?: boolean;
    },
) {
    const { state, outside, ...rest } = input as OwnedRecord<typeof input>;
    const props: Frame = rest;
    props.shown = input.shown ?? state.open;
    props.propagateClicks = false;
    props.propagateMotion = false;
    props.layerKind = "transient";
    if (state.dismissible) {
        props.dismissOn = { escape: true, outside: outside === true };
        props.onDismiss = state.close;
    }
    return createElement("div", props);
}
function Close(input: Toggle & { state: DialogState }) {
    const { state, ...rest } = input as OwnedRecord<typeof input>;
    const props: Button = rest;
    props.unstyled = true;
    props.onClick = state.close;
    if (!state.dismissible) props.disabled = true;
    return createElement("button", props);
}
export const Dialog = { Root: Overlay, Content: Root, Close };
