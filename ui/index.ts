import { createElement, type Element } from "@kumi/core";

export { Box, Image, Slot, Text } from "@kumi/core";
export type { FC, PropsWithChildren, UINode } from "@kumi/core";
export { copyRGB, isRGB, mixRGB, type RGB } from "./colors";

export function Button(this: void, props: Element<"button">["props"]) {
    return createElement("button", props);
}

export function Input(this: void, props: Element<"editbox">["props"]) {
    return createElement("editbox", props);
}
