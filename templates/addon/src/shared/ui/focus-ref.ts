import type { FocusRef, MountedElementKind, NodeRef } from "@kumi/core";

export function focusNodeRef<Kind extends MountedElementKind>(ref?: FocusRef): NodeRef<Kind> | undefined {
    if (ref === undefined) return;
    return node => ref(node === undefined ? undefined : { focus: () => node.focus() === true });
}
