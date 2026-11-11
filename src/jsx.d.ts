import type { NativeIntrinsicElements, UIElement } from "./elements";

declare global {
    namespace JSX {
        type Element = UIElement;
        interface IntrinsicElements extends NativeIntrinsicElements {}
        interface ElementChildrenAttribute {
            children: unknown;
        }
    }
}
