import { createElement, Listbox, Select as SelectParts, type Element } from "@kumi/core";

export { Box, For, Fragment, Image, Slot, Text } from "@kumi/core";
export type { FC, PropsWithChildren, UINode } from "@kumi/core";
export { copyRGB, hexToRGB, isRGB, mixRGB, rgbToHex, type RGB } from "./colors";

export function Button(this: void, props: Element<"button">["props"]) {
    return createElement("button", props);
}

export function Input(this: void, props: Element<"editbox">["props"]) {
    return createElement("editbox", props);
}

export function Switch(this: void, props: Element<"checkbox">["props"]) {
    return createElement("checkbox", props);
}

export function Slider(this: void, props: Element<"range">["props"]) {
    return createElement("range", props);
}

export const Select = { Root: Listbox, Trigger: SelectParts.Trigger, Content: SelectParts.Content, Item: SelectParts.Item };
