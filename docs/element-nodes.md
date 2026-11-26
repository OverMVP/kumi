# Mounted element nodes

Use `nodeRef` to receive a `KumiNode` after a native JSX element mounts. The existing `ref` still receives the native handle. A node ref receives `undefined` on release. A previously saved node becomes inert, including its navigation, native handle and geometry.

```tsx
import { Portal, type KumiNode, type NodeRef } from "@kumi/core";
import { ref } from "@kumi/state";

const menu = ref<KumiNode<"frame"> | undefined>(undefined);

interface ViewProps {
    readonly ref?: NodeRef<"frame">;
}

function View(props: ViewProps) {
    return (
        <div id="owner" nodeRef={props.ref}>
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

`children` returns a read-only snapshot. Repeated reads share it until the mounted child order changes. Node handles are created when a ref or traversal needs them. The renderer retires keyed branches through their scopes and replaces the ordered branches together.

A selector term is a kind such as `frame`, `#owner`, `.menu`, `[part=menu]` or `[data-state=open]`. Two terms separated by whitespace express one descendant relationship. Selectors and metadata are case-sensitive. A valid selector with no match returns a successful result. Unrecognized syntax returns `{ ok: false, reason: { kind: "invalid-selector", position, message } }`, with a zero-based offset.

## Native access

`node.rect()` returns `{ left, bottom, width, height }` in UI units for a readable native region. A secret anchor, an opaque coordinate or an unavailable rectangle yields `undefined`. `node.isShown()` reports readable native effective visibility. `node.focus()` attempts focus on a supported, visible and enabled element outside combat.

Use node metadata, logical traversal and the typed methods above in JSX views. Keep access to `node.native` inside the WoW adapter for client operations the node API does not expose. Pass a component's `props.ref` to an intrinsic `nodeRef` to expose its logical surface. See the [component contract](agents/components.md).

## Mount budget

[The Lua 5.1 fixture](../tests/lua/element-node-budget.ts) mounts 500 JSX nodes, reverses 352 keyed rows and disposes the tree. The other nodes include a three-level branch with 145 siblings. It checks that all 852 native frames survive the reorder and that 120 simulated idle frames enqueue no work and make no native writes after each phase.

Windows thread-cycle medians use 15 trials after three warm-ups. Allocation traffic is the Lua heap growth with GC stopped, in KiB. The logical table audit counts the framework's logical records, arrays and their Lua helper temporaries in a separate run. Columns list mount, reorder and teardown in that order.

| Version | Million thread cycles | Allocation traffic, KiB | Logical tables |
| --- | --- | --- | --- |
| Before nodes (`f1537db0`) | 49.551 / 36.412 / 17.256 | 9087.035 / 5171.125 / 2482.617 | 0 / 0 / 0 |
| Initial implementation (`bfdf70a`) | 52.229 / 37.436 / 20.348 | 9781.238 / 5179.227 / 2739.523 | 3061 / 1 / 1003 |
| Lazy node handles and scoped branches | 50.243 / 36.684 / 17.634 | 9570.629 / 5179.227 / 2609.117 | 1563 / 1 / 0 |

### Media resize budget

The same 500-node fixture measures a resize from 250 to 1,200 layout units across all thresholds. It also crosses only the 530-unit threshold to count affected native paint writes. The media case distributes 145 styled nodes over three thresholds and repeats mount and disposal three times.

| 500-node tree | Active media observers | Writes across one threshold | Writes across all thresholds | Observers after disposal | Idle work |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Without media | 0 | 0 | 0 | 0 | 0 |
| With media | 1 | 49 | 145 | 0 | 0 |

Use a [scoped native hook](native-hooks.md) when working with an existing client's frame outside the mounted JSX tree.
