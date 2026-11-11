declare namespace JSX {
    type Element = import("./elements").UIElement;
    interface ElementChildrenAttribute {
        children: unknown;
    }
}
