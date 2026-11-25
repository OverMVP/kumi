import type { Anchor, Binding } from "./elements";
import type { ImageVerticalGradient } from "./images";
import type { RuntimeScope } from "./runtime";
import type { Failure } from "./result";

type BoundValue = string | boolean | number | Anchor | ImageVerticalGradient;

/** Apply a static property once or subscribe to one reactive property for the mount's lifetime. */
export function bindValue<T extends BoundValue>(scope: RuntimeScope, value: Binding<T>,
    apply: (this: void, value: T) => void,
    equals: (this: void, previous: T | undefined, current: T) => boolean = (previous, current) => previous === current,
    validate?: (this: void, value: T) => Failure | undefined): Failure | undefined {
    if (typeof value !== "object" || !("value" in value)) {
        const failure = validate?.(value as T);
        if (failure !== undefined) return failure;
        apply(value as T);
        return;
    }
    let previous: T | undefined;
    const subscription = scope.watchEffect(() => {
        const next = value.value;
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
