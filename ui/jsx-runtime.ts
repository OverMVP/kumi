import { createElement, type Element, type ElementKey, type NativeIntrinsicElements, type NativeKind, type NativeTag, type UIElement } from "@kumi/core";

export { Fragment } from "@kumi/core";

export namespace JSX {
    export type Element = UIElement;
    export interface IntrinsicElements extends NativeIntrinsicElements {}
    export interface IntrinsicAttributes { key?: ElementKey }
    export interface ElementChildrenAttribute { children: unknown }
}

export function jsx<K extends NativeTag>(this: void, component: K, props: NativeIntrinsicElements[K], key?: ElementKey): Element<NativeKind<K>>;
export function jsx<Props, Node extends UIElement>(this: void, component: (this: void, props: Props) => Node,
    props: Props, key?: ElementKey): Node;
export function jsx<Props>(this: void, component: NativeTag | ((this: void, props: Props) => UIElement),
    props: Props, key?: ElementKey) {
    const inputs = key === undefined ? props : { ...props, key };
    if (typeof component === "string") return createElement(component, inputs as NativeIntrinsicElements[NativeTag]);
    return createElement(component, inputs);
}

export const jsxs = jsx;
