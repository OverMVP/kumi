import type { ElementKey, IntrinsicElements as KumiIntrinsicElements, UIElement } from "./elements";

declare global {
    namespace JSX {
        type Element = UIElement;
        interface IntrinsicElements extends KumiIntrinsicElements {}
        interface IntrinsicAttributes { key?: ElementKey }
        interface ElementChildrenAttribute {
            children: unknown;
        }
    }
}
