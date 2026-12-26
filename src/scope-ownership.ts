import type { Boundary } from "./error-capture";
import type { Failure } from "./result";
import { ownedArray } from "./owned-collections";
import type { Scope, Owned, ReactiveScope } from "./reactivity";

export function cleanupFailure(value: unknown): Failure | undefined {
    if (value == null || typeof value !== "object") return;
    const candidate = value as Partial<Failure>;
    if (candidate.ok !== false || typeof candidate.reason !== "string") return;
    return candidate as Failure;
}

/** Record an owned entry and return its position. */
export function own(scope: Scope, entry: Owned): number {
    let owned = scope.owned;
    if (owned === undefined) {
        owned = ownedArray<Owned>();
        scope.owned = owned;
    }
    owned.push(entry);
    return owned.length - 1;
}

/** @internal Create a child scope that its parent disposes, and that leaves its parent when disposed first. */
export function adoptChild<Child extends Scope>(this: void, parent: Scope, child: Child): Child {
    if (parent.stale < 0) {
        child.stale = -1;
        return child;
    }
    child.parent = parent;
    child.slot = own(parent, child);
    return child;
}

/** @internal The methods a scope has created so far. */
export interface BoundMethods {
    boundary?: Boundary;
    computed?: ReactiveScope["computed"];
    watchEffect?: ReactiveScope["watchEffect"];
    bindEffect?: ReactiveScope["bindEffect"];
    watch?: ReactiveScope["watch"];
    onDispose?: ReactiveScope["onDispose"];
    dispose?: ReactiveScope["dispose"];
    isActive?: ReactiveScope["isActive"];
    fork?: unknown;
    nextTick?: unknown;
    report?: unknown;
    createRoutine?: unknown;
}

/** @internal */
export function boundMethods(this: void, scope: Scope): BoundMethods {
    let bound = scope.bound;
    if (bound === undefined) {
        bound = {};
        scope.bound = bound;
    }
    return bound;
}
