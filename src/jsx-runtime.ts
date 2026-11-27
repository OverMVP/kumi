import { createElement, type Element, type ElementKey, type IntrinsicElements as KumiIntrinsicElements, type IntrinsicKind, type IntrinsicTag, type UIElement } from "./elements";

export { Fragment } from "./elements";

export namespace JSX {
    export type Element = UIElement;
    export interface IntrinsicElements extends KumiIntrinsicElements {}
    export interface IntrinsicAttributes { key?: ElementKey }
    export interface ElementChildrenAttribute { children: unknown }
}

export function jsx<K extends IntrinsicTag>(this: void, component: K, props: KumiIntrinsicElements[K], key?: ElementKey): Element<IntrinsicKind<K>>;
export function jsx<Props, Node extends UIElement>(this: void, component: (this: void, props: Props) => Node,
    props: Props, key?: ElementKey): Node;
export function jsx<Props>(this: void, component: IntrinsicTag | ((this: void, props: Props) => UIElement),
    props: Props, key?: ElementKey) {
    let inputs = props;
    if (key !== undefined) {
        const keyed: Record<string, unknown> = {};
        const source = props as Record<string, unknown>;
        for (const name of Object.keys(source)) keyed[name] = source[name];
        keyed.key = key;
        inputs = keyed as Props;
    }
    if (typeof component === "string") return createElement(component, inputs as KumiIntrinsicElements[IntrinsicTag]);
    return createElement(component, inputs);
}

export const jsxs = jsx;
