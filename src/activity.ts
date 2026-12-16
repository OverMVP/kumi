import { withReactiveScope } from "./reactive-scope";
import { fail, ok, type Result } from "./result";
import type { RuntimeScope } from "./runtime";

export interface Activity<T> {
    readonly value: T;
    dispose(this: void): Result<void>;
}

/** Bind hooks created after setup to a replaceable child of the owning lifetime. */
export function startActivity<T>(this: void, owner: RuntimeScope, setup: (this: void) => T): Result<Activity<T>> {
    if (!owner.isActive()) return fail("Cannot start an activity after disposal");
    const child = owner.fork();
    const result = withReactiveScope(child, setup);
    if (!result.ok) {
        const released = child.dispose();
        return released.ok ? result : fail(result.reason + "\nActivity cleanup: " + released.reason);
    }
    if (!child.isActive()) return fail("Activity disposed during setup");
    return ok({ value: result.value, dispose: child.dispose });
}
