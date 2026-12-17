import { currentScope, withReactiveScope } from "./reactive-scope";
import { fail, ok, type Failure, type Result } from "./result";
import type { RuntimeScope } from "./runtime";

export interface Activity<T> {
    readonly value: T;
    dispose(this: void): Result<void>;
}

/** Bind hooks created after setup to a replaceable child of the owning lifetime. */
export function startActivity<T>(this: void, owner: RuntimeScope, setup: (this: void, lifetime: RuntimeScope) => T): Result<Activity<T>> {
    if (!owner.isActive()) return fail("Cannot start an activity after disposal");
    const child = owner.fork();
    const result = withReactiveScope(child, () => setup(child));
    if (!result.ok) {
        const released = child.dispose();
        return released.ok ? result : fail(result.reason + "\nActivity cleanup: " + released.reason);
    }
    if (!child.isActive()) return fail("Activity disposed during setup");
    return ok({ value: result.value, dispose: child.dispose });
}

/** Rebuild subscriptions only on a key change. The previous activity stops before setup runs. */
export function useActivity<Key>(this: void, source: (this: void) => Key, setup: (this: void, key: Key) => void) {
    const owner = currentScope();
    if (owner === undefined) throw new Error("useActivity requires an active lifetime");
    let active: Activity<void> | undefined;
    const subscription = owner.watch(source, key => {
        const released = active?.dispose();
        active = undefined;
        const next = startActivity(owner, () => setup(key));
        if (!next.ok) return next;
        active = next.value;
        if (released?.ok === false) return released;
    }, { immediate: true });
    if (!subscription.ok) return subscription;
    return ok(() => {
        subscription.value();
        owner.report(active?.dispose());
        active = undefined;
    });
}

/** Install a group of hooks together. A failed hook releases everything installed before it. */
export function installSubscriptions(this: void, owner: RuntimeScope,
    setup: (this: void, lifetime: RuntimeScope) => void | Failure) {
    const installed = startActivity(owner, setup);
    if (!installed.ok) return installed;
    const failure = installed.value.value;
    if (!failure) return ok(installed.value.dispose);
    const released = installed.value.dispose();
    return released.ok ? failure : fail(failure.reason + "\nSubscription cleanup: " + released.reason);
}
