# Mounted element nodes

Use `nodeRef` to receive a `KumiNode` after a native JSX element mounts. The existing `ref` still receives the native handle. A node ref receives `undefined` on release. A previously saved node becomes inert, including its navigation, native handle and geometry.

```tsx
import { createElement, Fragment, Portal, type KumiNode } from "@kumi/core";
import { ref } from "@kumi/state";

const menu = ref<KumiNode<"frame"> | undefined>(undefined);

function View() {
    return (
        <div id="owner">
            <Portal>
                <div part="menu" data-state="open" nodeRef={node => { menu.value = node; }} />
            </Portal>
        </div>
    );
}
```

The menu's logical parent has ID `owner`. A portal mounts in the host's `portalRoot` or `UIParent`, or under an explicit frame node passed as `target`. Its children keep their JSX parent and follow that parent's visibility. Fragments, transitions, keyed-list wrappers and the portal wrapper are transparent to traversal. Retained keyed rows preserve their mounted node identities when the logical sibling order changes.

## Traversal and selectors

`parent`, `children`, `firstChild`, `lastChild`, `previousSibling` and `nextSibling` follow the mounted JSX tree. A mounted leaf has an empty children list. `contains` includes the node itself. `closest` tests the node first. `querySelector` and `querySelectorAll` search descendants in their mounted order. The same logical descendants count as inside for click-outside handling. Pass another node or its ref in `inside` when a separate root is also inside the layer.

A selector term is a kind such as `frame`, `#owner`, `.menu`, `[part=menu]` or `[data-state=open]`. Two terms separated by whitespace express one descendant relationship. Selectors and metadata are case-sensitive. A valid selector with no match returns a successful result. Unrecognized syntax returns `{ ok: false, reason: { kind: "invalid-selector", position, message } }`, with a zero-based offset.

## Native access

`node.rect()` returns `{ left, bottom, width, height }` in UI units for a readable native region. A secret anchor, an opaque coordinate or an unavailable rectangle yields `undefined`. `node.isShown()` reports readable native effective visibility. `node.focus()` attempts focus on a supported, visible and enabled element outside combat.

Native services can use `node.native` for client operations that the node API does not expose. JSX views can use node metadata, logical traversal and the typed methods above.
