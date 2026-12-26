import { createContext } from "./context";
import { ref, runUntracked, type ComputedOptions, type ComputedRef, type ReadonlyRef, type Ref, type RefOptions } from "./reactivity";
import { fail, type Result } from "./result";
import type { RuntimeScope } from "./runtime";

const context = createContext<RuntimeScope>();
const missingScope = fail("Reactive subscriptions require an active scope");

export function withReactiveScope<Output>(scope: RuntimeScope, setup: (this: void) => Output) {
    return context.run(scope, setup, scope.protect);
}

/** The scope of the component being set up, if any. Lets APIs bind their lifetime without an explicit scope. */
export function currentScope(): RuntimeScope | undefined {
    return context.use();
}

function missingComputationScope(operation: "computed" | "computedResult", options?: string | ComputedOptions<never>) {
    const name = typeof options === "string" ? options : options?.name;
    return name === undefined || name === "" ? missingScope : fail(`${operation} ${name}: ${missingScope.reason}`);
}

/** A cached derived value. Pass a name, or `{ name, equals }` to decide when a recomputed value is unchanged. */
export function computed<Value>(read: (this: void) => Value, options?: string | ComputedOptions<Value>) {
    return context.use()?.computed(read, options) ?? ref<Result<Value>>(missingComputationScope("computed", options as string | ComputedOptions<never> | undefined)) as unknown as ComputedRef<Value>;
}

export function computedResult<Value>(read: (this: void) => Result<Value>, options?: string | ComputedOptions<Value>) {
    return context.use()?.computedResult(read, options) ?? ref<Result<Value>>(missingComputationScope("computedResult", options as string | ComputedOptions<never> | undefined)) as unknown as ComputedRef<Value>;
}

/**
 * A ref that holds the current value of a getter and follows it. Unlike `computed`, its value is the plain value and not a
 * `Result`, so a control can bind it directly. The first read belongs to the follower, so a component that creates it
 * while it is set up inside a reactive keyed `.map` does not subscribe that map to what the getter reads.
 *
 * The ref compares by identity. A getter that builds a new array or record on every change notifies its readers each
 * time. Pass `{ equals }`, such as `structuralEquals` from `@kumi/wow`, to keep the previous value when the content is the
 * same. It needs an active scope to keep following: without one it holds the value read at creation.
 */
export function followRef<Value>(read: (this: void) => Value, options?: RefOptions<Value>): ReadonlyRef<Value> {
    const scope = context.use();
    if (scope === undefined) return ref(read(), options);

    let value: Ref<Value> | undefined;
    function update(this: void) {
        const next = read();
        if (value === undefined) value = ref(next, options);
        else value.value = next;
    }
    const subscription = scope.watchEffect(update);
    if (value === undefined) {
        // Store hydration can defer effects. Supply a snapshot without tracking the parent.
        const initial = subscription.ok ? runUntracked(read, scope.protect) : subscription;
        value = ref(initial.ok ? initial.value : read(), options);
        // A failed first run is detached. Retry if the getter recovered.
        if (!subscription.ok) scope.watchEffect(update);
    }
    return value;
}

export const watch: RuntimeScope["watch"] = (source, change, options) =>
    context.use()?.watch(source, change, options) ?? missingScope;

export const watchEffect: RuntimeScope["watchEffect"] = (effect, label) =>
    context.use()?.watchEffect(effect, label) ?? missingScope;
