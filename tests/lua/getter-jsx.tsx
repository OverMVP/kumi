import { withReactiveScope } from "../../src/reactive-scope";
import { isReactiveRef } from "../../src/reactivity";
import { createElement, ref, setupRefKind, type Binding, type ComputedRef, type UIElement } from "@kumi/core";
import { computed } from "@kumi/state";
import { createRuntime } from "../../src/runtime";

declare function error(this: void, message: string): never;

function check(condition: unknown, message: string) {
    if (!condition) error(message);
}

interface Props { readonly size: Binding<number>; readonly cached?: ComputedRef<number> }
let received: Props | undefined;
function Box(props: Props): UIElement {
    received = props;
    return <div width={props.size} height={10} />;
}

const runtime = createRuntime(() => () => {});
const scope = runtime.scope();
const base = ref(2);
let native: UIElement | undefined;
withReactiveScope(scope, () => {
    const shared = computed(() => base.value * 3);
    native = <texture src="x" width={computed(() => base.value + 1)} height={10} />;
    return <Box size={shared} />;
});

const width = (native!.props as { width: unknown }).width;
check(isReactiveRef(width) && setupRefKind(width) === undefined, "An inline computed on a native prop becomes a getter ref");
check((width as { value: number }).value === 3, "The getter ref reads its source");
check(setupRefKind(received!.size) === "computed", "A computed kept in a variable stays a computed");

withReactiveScope(scope, () => <Box size={computed(() => base.value * 2)} cached={computed(() => base.value)} />);
check(setupRefKind(received!.size) === undefined && (received!.size as { value: number }).value === 4,
    "An inline computed on a binding prop of a component becomes a getter ref");
check(setupRefKind(received!.cached) === "computed", "A prop that requires a computed keeps it");
