# Reactive text children

Pass a ref or computed that produces a public string or number as a JSX child. Import reactive primitives from `@kumi/state` and use `PropsWithChildren` from `@kumi/core` for a component that forwards its children.

These examples use the [starter's automatic JSX configuration](compiler.md#use-automatic-jsx).

```tsx
import { type PropsWithChildren } from "@kumi/core";
import { computed, ref } from "@kumi/state";

function Label({ children }: PropsWithChildren) {
    return <span>{children}</span>;
}

function InventorySummary() {
    const count = ref(3);
    const itemLabel = computed(() => count.value === 1 ? "item" : "items");

    return (
        <div>
            <Label>{count} {itemLabel}</Label>
            <button onClick={() => { count.value++; }}>Add {itemLabel}</button>
        </div>
    );
}
```

`<span>`, `<text>`, and `<h1>` through `<h6>` join text children into a single label. Styled buttons use the same rule for their label. A ref directly under a frame or an unstyled button produces a text node of its own. Arrays and fragments can group children.

Text children are read when the label binds at mount. Later changes update the mounted text, including inside a keyed row. If a computed fails after mount, the label retains its last text and can update again when the computed recovers.

Existing `value` bindings still work and take precedence over children on text elements and styled buttons. Use `<option>` children for static labels. Pass secret WoW text and numbers through the native adapters that accept those values.

For a collection of text rows, use a stable explicit key on every row and a stylesheet class for its layout. [Keyed list](components.md#lists)
