import type { NativeHandle } from "./elements";
import type { NodeQuery, SelectorNode } from "./node-selectors";

export type MountedElementKind = "frame" | "image" | "text" | "statusbar" | "button" | "scrollview" | "slot"
    | "editbox" | "checkbox" | "range" | "listbox";

export interface NodeRect {
    readonly left: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
}

export interface KumiNode<Kind extends MountedElementKind = MountedElementKind> extends SelectorNode {
    readonly kind?: Kind;
    readonly parent?: KumiNode;
    readonly children?: readonly KumiNode[];
    readonly firstChild?: KumiNode;
    readonly lastChild?: KumiNode;
    readonly previousSibling?: KumiNode;
    readonly nextSibling?: KumiNode;
    readonly native?: NativeHandle<Kind>;
    closest(selector: string): NodeQuery<KumiNode | undefined> | undefined;
    querySelector(selector: string): NodeQuery<KumiNode | undefined> | undefined;
    querySelectorAll(selector: string): NodeQuery<readonly KumiNode[]> | undefined;
    contains(node: KumiNode): boolean | undefined;
    rect(): NodeRect | undefined;
    isShown(): boolean | undefined;
    focus(): boolean | undefined;
}

export type NodeRef<Kind extends MountedElementKind> = (this: void, node?: KumiNode<Kind>) => void;
