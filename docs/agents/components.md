# Kumi component contract

## Declare and render components

Declare component names in PascalCase. Use the same name in the declaration, export and JSX tag. Render components with JSX, including when composing a route or forwarding props. A route or other render callback returns a JSX element such as `<EditorShell {...props} />`.

Every component takes one typed, read-only `props` object. Declare the optional `ref` field on that object. Keep changing data as Kumi bindings from the store, a ref or a computed value. Pass the binding itself to the intrinsic property or the next component. For derived values, read the current value inside a reactive computation with an owning scope. Static inputs can be literal values.

```tsx
import type { Binding, NodeRef } from "@kumi/core";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";

interface PreviewPanelProps {
    readonly title: Binding<string>;
    readonly ref?: NodeRef<"frame">;
}

export function PreviewPanel(props: PreviewPanelProps) {
    return (
        <div className={styles.editor} nodeRef={props.ref}>
            <text value={props.title} />
        </div>
    );
}

export function QuickBarPreview(props: PreviewPanelProps) {
    return <PreviewPanel {...props} />;
}
```

## Expose a reference through props

Callers use `<PreviewPanel title={title} ref={receivePanel} />`. Kumi passes the reference in `props.ref` alongside the other inputs. A component forwards it to one stable logical element via `nodeRef` or to another component via `ref`. For a component with several roots, choose the element that represents its public surface. For specialized controls, expose a narrow handle such as `FocusRef` and forward it to the input.

The renderer calls a node ref with its handle after mount and with `undefined` on release. A caller can keep the target in its own ref by supplying a callback. Retained keyed rows keep their handle on reorder. A node handle stops working once the associated element is released. See [Mounted element nodes](../element-nodes.md) for the public operations.

## Keep frame work at the adapter boundary

Declare Kumi-owned UI, layout and layers through JSX and SCSS. Use state and bindings for visibility, size, layout, paint and other changes. Services coordinate state, events and lifecycle. They request capabilities through feature adapters when the WoW client requires an existing Blizzard frame, a protected operation or an otherwise unexposed native capability. Implement those capabilities in `@kumi/wow` and call them from the feature's `api/` layer. Native mounting, frame and region creation, positioning, paint writes and script installation belong at that boundary. Views use logical node refs or focus handles.

Use `<image>` for packed artwork and `<texture>` for a reactive FileID or path. Use `<cooldown>` for an already readable timing binding and `secureAction` on a button to bind one protected action. Mount a protected tree with `mountProtectedView` from an adapter. Use SCSS for paint and explicit reactive anchors where secure layout requires them.

During migration, identify who owns the frame before replacing the native call. Move Kumi-owned rendering into a view and its stylesheet. Pass operations on Blizzard-owned or secure frames through a typed adapter and preserve its protection checks and lifecycle. Keep direct native calls or handles out of services and presentation code.
