import type { ActionSlot, Anchor, Binding, CooldownValue, NativeCooldown } from "./elements";
import type { ImageVerticalGradient } from "./images";
import { isReactiveRef, runUntracked, type BindingState, type ReadonlyRef } from "./reactivity";
import type { RuntimeScope } from "./runtime";
import type { Failure, Result } from "./result";
import { TextBinding } from "./text-children";

type BoundValue = string | boolean | number | ActionSlot | Anchor | CooldownValue | NativeCooldown | ImageVerticalGradient | undefined;

/** @internal Recognize reactive values before falling back to structural refs. */
export function isBindingRef(value: unknown): value is ReadonlyRef<unknown> {
    return value !== null && typeof value === "object" && (isReactiveRef(value) || value instanceof TextBinding || "value" in value);
}

/** Apply a static property once or subscribe to one reactive property for the mount's lifetime. */
const sameValue = (previous: unknown, current: unknown) => previous === current;

export function bindValue<T extends BoundValue>(scope: RuntimeScope, value: Binding<T>,
    apply: (this: void, value: T) => void,
    equals: (this: void, previous: T | undefined, current: T) => boolean = sameValue,
    validate?: (this: void, value: T) => Failure | undefined): Failure | undefined {
    if (!isBindingRef(value)) {
        const applied = runUntracked(() => {
            const failure = validate?.(value as T);
            if (failure !== undefined) return failure;
            apply(value as T);
        }, scope.protect);
        return applied.ok ? applied.value : applied;
    }
    // The binding's state lives in one tuple on its effect node: no closures per binding.
    const state: BindingState = [value as ReadonlyRef<unknown>, apply as (this: void, value: never) => void,
        equals as (this: void, previous: never, current: never) => boolean, validate as ((this: void, value: never) => Failure | undefined) | undefined,
        undefined, false];
    return scope.bindEffect(state);
}
