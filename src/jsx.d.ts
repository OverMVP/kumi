import type { ElementKey, NativeIntrinsicElements, UIElement } from "./elements";

declare global {
    namespace JSX {
        type Element = UIElement;
        interface IntrinsicElements extends NativeIntrinsicElements {}
        interface IntrinsicAttributes { key?: ElementKey }
        interface ElementChildrenAttribute {
            children: unknown;
        }
    }
}
