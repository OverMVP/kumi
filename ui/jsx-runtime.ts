import { createElement, type Element, type NativeIntrinsicElements, type NativeTag, type UIElement } from "@kumi/core";

export namespace JSX {
    export type Element = UIElement;
    export interface IntrinsicElements extends NativeIntrinsicElements {}
    export interface ElementChildrenAttribute { children: unknown }
}

export function jsx<K extends NativeTag>(this: void, component: K, props: NativeIntrinsicElements[K], key?: string): Element<K>;
export function jsx<Props, Node extends UIElement>(this: void, component: (this: void, props: Props) => Node,
    props: Props, key?: string): Node;
export function jsx<Props>(this: void, component: NativeTag | ((this: void, props: Props) => UIElement),
    props: Props) {
    if (typeof component === "string") return createElement(component, props as NativeIntrinsicElements[NativeTag]);
    return createElement(component, props);
}

export const jsxs = jsx;
