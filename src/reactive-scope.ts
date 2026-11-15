import { createContext } from "./context";
import { ref } from "./reactivity";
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

export function computed<Value>(read: (this: void) => Value, name?: string) {
    return context.use()?.computed(read, name) ?? ref<Result<Value>>(missingScope);
}

export function computedResult<Value>(read: (this: void) => Result<Value>, name?: string) {
    return context.use()?.computedResult(read, name) ?? ref<Result<Value>>(missingScope);
}

export const watch: RuntimeScope["watch"] = (read, change, immediate) =>
    context.use()?.watch(read, change, immediate) ?? missingScope;

export const watchEffect: RuntimeScope["watchEffect"] = effect =>
    context.use()?.watchEffect(effect) ?? missingScope;
