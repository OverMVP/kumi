import type { FocusRef, MountedElementKind, NodeRef } from "@kumi/core";

/** Turn a form field's focus ref into a node ref for the control that should take focus. */
export function focusNodeRef<Kind extends MountedElementKind>(ref?: FocusRef): NodeRef<Kind> | undefined {
    if (ref === undefined) return;
    return (node) => ref(node === undefined ? undefined : { focus: () => node.focus() === true });
}
