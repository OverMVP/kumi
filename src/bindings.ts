import type { ActionSlot, Anchor, Binding, CooldownValue, NativeCooldown, TextureCoordinates } from "./elements";
import type { ImageVerticalGradient } from "./images";
import type { LayoutLength } from "./layout-length";
import { bindOwnedEffect, createBinding, isReactiveRef, runUntracked, type ReadonlyRef } from "./reactivity";
import type { RuntimeScope } from "./runtime";
import type { Failure, Result } from "./result";
import { TextBinding } from "./text-children";

type BoundValue = string | boolean | LayoutLength | ActionSlot | Anchor | CooldownValue | NativeCooldown | ImageVerticalGradient | TextureCoordinates | undefined;

/** @internal Recognize reactive values before falling back to structural refs. */
export function isBindingRef(value: unknown): value is ReadonlyRef<unknown> {
    return value !== null && typeof value === "object" && (isReactiveRef(value) || value instanceof TextBinding || "value" in value);
}

const sameValue = (previous: unknown, current: unknown) => previous === current;

/**
 * Apply a static property once or subscribe to one reactive property for the mount's lifetime. A target, such as the
 * region a shared apply function writes, reaches apply as its second argument, so the binding needs no closure.
 */
export function bindValue<T extends BoundValue, Target = undefined>(scope: RuntimeScope, value: Binding<T>,
    apply: (this: void, value: T, target: Target) => void,
    equals: (this: void, previous: T | undefined, current: T) => boolean = sameValue,
    validate?: (this: void, value: T) => Failure | undefined, target?: Target): Failure | undefined {
    if (!isBindingRef(value)) {
        const applied = runUntracked(() => {
            const failure = validate?.(value as T);
            if (failure !== undefined) return failure;
            apply(value as T, target as Target);
        }, scope.protect);
        return applied.ok ? applied.value : applied;
    }
    // The binding is one tuple that becomes its own effect node: no closures per binding.
    return bindOwnedEffect(scope, createBinding(value as ReadonlyRef<unknown>, apply as (this: void, value: never, target: never) => void,
        equals as (this: void, previous: never, current: never) => boolean,
        validate as ((this: void, value: never) => Failure | undefined) | undefined, target));
}
