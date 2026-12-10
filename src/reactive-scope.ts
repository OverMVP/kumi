import { createContext } from "./context";
import { ref, type ComputedOptions, type ComputedRef } from "./reactivity";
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

export const watch: RuntimeScope["watch"] = (read, change, options) =>
    context.use()?.watch(read, change, options) ?? missingScope;

export const watchEffect: RuntimeScope["watchEffect"] = effect =>
    context.use()?.watchEffect(effect) ?? missingScope;
