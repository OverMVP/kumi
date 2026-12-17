import { withReactiveScope } from "../src/reactive-scope";
import { runUntracked, type ReadonlyRef } from "../src/reactivity";
import type { RuntimeScope } from "../src/runtime";
import type { UnitModel } from "./unit";
import type { UnitPowerSource } from "./unit-power";
import type { UnitNames } from "./unit-name";
import type { RaidMarkerIndex } from "./raid-marker";

export interface UnitPart<T> {
    readonly source: T;
    refresh(this: void, present: boolean): void;
}

export interface PowerPart extends UnitPart<UnitPowerSource> {
    poll(this: void, unknownOwner: boolean, details: boolean): void;
}

/** Lazily attached to the owner's scope, even when requested by a shorter-lived view. */
export interface UnitParts {
    readonly scope: RuntimeScope;
    readonly relative: boolean;
    power?: PowerPart;
    name?: UnitPart<ReadonlyRef<UnitNames | undefined>>;
    portrait?: UnitPart<ReadonlyRef<number>>;
    marker?: UnitPart<ReadonlyRef<RaidMarkerIndex | undefined>>;
}

export function installPart<Part extends UnitPart<unknown>>(
    unit: UnitModel,
    setup: (this: void, unit: UnitModel) => Part,
): Part {
    const result = withReactiveScope(unit.parts.scope, () => setup(unit));
    if (!result.ok) throw new Error(result.reason);
    // A view may mount inside a keyed list. Reading the initial sample must not
    // subscribe that list to the unit's availability or resource values.
    const initial = runUntracked(() => {
        if (unit.visible.value) result.value.refresh(true);
    }, unit.parts.scope.protect);
    if (!initial.ok) throw new Error(initial.reason);
    return result.value;
}

export function refreshDetails(parts: UnitParts, present: boolean) {
    parts.name?.refresh(present);
    parts.portrait?.refresh(present);
    parts.marker?.refresh(present);
}
