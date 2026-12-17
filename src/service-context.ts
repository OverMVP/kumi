import { createContext } from "./context";
import { direct, formatFailure, protectLocalSetup } from "./result";
import type { RuntimeScope } from "./runtime";
import type { Inject } from "./store-host";

// Keyed rows capture this context when their list is declared. Bind only the
// module's entry points, never individual children or event callbacks.
const services = createContext<Inject>();

export function currentServices(this: void): Inject | undefined {
    return services.use();
}

export function runModuleSetup<Output>(this: void, owner: RuntimeScope, resolve: Inject | undefined,
    setup: (this: void) => Output): Output {
    if (resolve === undefined) return setup();
    if (!owner.isActive()) throw new Error("Cannot set up a view after its module was disposed");
    const protect = owner.protect === direct ? protectLocalSetup : owner.protect;
    const result = services.run(resolve, setup, protect);
    if (!result.ok) throw new Error(formatFailure(result));
    return result.value;
}

export function bindModuleSetup<Input, Output>(this: void, owner: RuntimeScope, resolve: Inject | undefined,
    setup: (this: void, input: Input) => Output): (this: void, input: Input) => Output {
    if (resolve === undefined) return setup;
    return input => runModuleSetup(owner, resolve, () => setup(input));
}
