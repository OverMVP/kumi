interface Props {
    width?: number;
    height?: number;
    visible?: boolean;
    caption?: string;
    children?: unknown;
}

type Kind = "frame" | "label" | "fragment";
type Child = LayoutNode | string;

export interface LayoutNode {
    kind: Kind;
    props: Props | undefined;
    first?: Child;
    second?: Child;
}

export function Fragment(_props: Props, first?: Child, second?: Child): LayoutNode {
    return { kind: "fragment", props: undefined, first, second };
}

export function createElement(kind: Kind | ((this: void, props: Props, first?: Child, second?: Child) => LayoutNode),
    props?: Props, first?: Child, second?: Child): LayoutNode {
    if (typeof kind === "function") return kind(props ?? {}, first, second);
    return { kind, props, first, second };
}

export declare namespace createElement {
    namespace JSX {
        type Element = LayoutNode;
        interface IntrinsicElements {
            frame: { width: number; height: number; visible?: boolean; children?: unknown };
            label: { caption: string };
        }
        interface ElementChildrenAttribute {
            children: unknown;
        }
    }
}
