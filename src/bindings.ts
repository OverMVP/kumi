import type { ActionSlot, Anchor, Binding, CooldownValue } from "./elements";
import type { ImageVerticalGradient } from "./images";
import type { ReadonlyRef } from "./reactivity";
import type { RuntimeScope } from "./runtime";
import type { Failure, Result } from "./result";
import { TextBinding } from "./text-children";

type BoundValue = string | boolean | number | ActionSlot | Anchor | CooldownValue | ImageVerticalGradient | undefined;

/** Apply a static property once or subscribe to one reactive property for the mount's lifetime. */
export function bindValue<T extends BoundValue>(scope: RuntimeScope, value: Binding<T>,
    apply: (this: void, value: T) => void,
    equals: (this: void, previous: T | undefined, current: T) => boolean = (previous, current) => previous === current,
    validate?: (this: void, value: T) => Failure | undefined): Failure | undefined {
    // Lua can invoke an accessor when checking for a property. A text binding reads its fragments in the effect.
    if (typeof value !== "object" || !((value as object) instanceof TextBinding || "value" in value)) {
        const failure = validate?.(value as T);
        if (failure !== undefined) return failure;
        apply(value as T);
        return;
    }
    const ref = value as ReadonlyRef<T | Result<T>>;
    let previous: T | undefined;
    const subscription = scope.watchEffect(() => {
        const next = ref.value;
        if (typeof next === "object" && "ok" in next && !next.ok) return next;
        const current = typeof next === "object" && "ok" in next ? next.value : next;
        const failure = validate?.(current);
        if (failure !== undefined) return failure;
        if (equals(previous, current)) return;
        apply(current);
        previous = current;
    });
    return subscription.ok ? undefined : subscription;
}
