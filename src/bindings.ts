import type { ActionSlot, Anchor, Binding, CooldownValue, NativeCooldown } from "./elements";
import type { ImageVerticalGradient } from "./images";
import { isReactiveRef, runUntracked, type ReadonlyRef } from "./reactivity";
import type { RuntimeScope } from "./runtime";
import type { Failure, Result } from "./result";
import { TextBinding } from "./text-children";

type BoundValue = string | boolean | number | ActionSlot | Anchor | CooldownValue | NativeCooldown | ImageVerticalGradient | undefined;

/** @internal Recognize reactive values before falling back to structural refs. */
export function isBindingRef(value: unknown): value is ReadonlyRef<unknown> {
    return value !== null && typeof value === "object" && (isReactiveRef(value) || value instanceof TextBinding || "value" in value);
}

/** Apply a static property once or subscribe to one reactive property for the mount's lifetime. */
export function bindValue<T extends BoundValue>(scope: RuntimeScope, value: Binding<T>,
    apply: (this: void, value: T) => void,
    equals: (this: void, previous: T | undefined, current: T) => boolean = (previous, current) => previous === current,
    validate?: (this: void, value: T) => Failure | undefined): Failure | undefined {
    if (!isBindingRef(value)) {
        const applied = runUntracked(() => {
            const failure = validate?.(value as T);
            if (failure !== undefined) return failure;
            apply(value as T);
        }, scope.protect);
        return applied.ok ? applied.value : applied;
    }
    const ref = value as ReadonlyRef<T | Result<T>>;
    let previous: T | undefined;
    let initialized = false;
    const subscription = scope.watchEffect(() => {
        const next = ref.value;
        if (typeof next === "object" && "ok" in next && !next.ok) return next;
        const current = typeof next === "object" && "ok" in next ? next.value : next;
        const applied = runUntracked(() => {
            const failure = validate?.(current);
            if (failure !== undefined) return failure;
            if (initialized && equals(previous, current)) return;
            apply(current);
            previous = current;
            initialized = true;
        }, scope.protect);
        return applied.ok ? applied.value : applied;
    });
    return subscription.ok ? undefined : subscription;
}
