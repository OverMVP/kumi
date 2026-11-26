# Reactive reads in JSX

JSX evaluates its children and prop expressions as it constructs the element. A ref read there gives the element the current value. Pass the ref itself to reactive props and [text children](text-children.md). Use `computed` for derived text and bindings.

```tsx
import { computed, ref } from "@kumi/state";

export function InventoryCount() {
    const count = ref(3);
    const caption = computed(() => count.value + " items");

    return <button onClick={() => { count.value++; }}>{caption}</button>;
}
```

For visibility, pass a boolean ref or computed to a region’s `shown` prop. Direct JSX maps over reactive sources can use ordinary ref reads in their receivers and keyed inline rows. The JSX transform puts those reads inside tracked callbacks. Optional chains and maps followed by another call remain ordinary JSX expressions.

The app’s ESLint rule and native build check original TSX for eager reads of Kumi `Ref` and `ReadonlyRef` values, including reads in style objects, spreads and directly invoked functions. Kumi tracks the read callbacks for `computed`, `computedResult`, `watchEffect`, and `watch`. JSX constructed inside a `watch` change callback is checked for eager reads. Form context by itself does not track child reads.

The check follows the TypeScript declaration of `value` across aliases and inheritance. Plain object properties, custom getters and unions containing a plain object do not trigger it. Reads inside deferred handlers are allowed. The rule inspects any JSX constructed in those handlers, and it leaves helper call chains and unknown callback invocation behavior outside its scope.

The [styled counter](examples.md#create-a-reactive-ui-component) uses these bindings with the starter’s automatic JSX configuration and typed SCSS classes.
