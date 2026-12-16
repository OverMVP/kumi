import type { OwnedMap } from "../src/owned-collections";
import { batch } from "../state";
import type { Frame } from "./frames";
import { nameplateHost, nameplateMatches } from "./nameplate-host";
import { api, reveal } from "./native";
import { protect } from "./protect";
import type { NameplatesDriverSlot, NameplatesDriverAdapter, ActivePlate } from "./nameplates-driver";

export function applyIdentity<Identity, Slot extends NameplatesDriverSlot<Identity>, Data>(adapter: NameplatesDriverAdapter<Identity, Slot, Data>,
    unit: string, plate: ActivePlate<Slot>, setupStacking: (this: void, plate: ActivePlate<Slot>) => void): string | undefined {
    const identity = adapter.readIdentity(unit);
    if (!identity.ok) return;
    const excluded = adapter.exclusion?.(identity.value);
    if (excluded === undefined) {
        plate.slot.identity.value = identity.value;
        setupStacking(plate);
        return;
    }
    return excluded;
}

export function aliasUnit(baseOwners: OwnedMap<Frame, string>, pendingRemovals: OwnedMap<string, number>,
    alias: "target" | "focus", previous?: string): string | undefined {
    const base = protect(() => reveal(api.C_NamePlate.GetNamePlateForUnit(alias, false)) as Frame | undefined);
    const owner = base.ok && base.value !== undefined ? baseOwners.get(base.value) : undefined;
    if (owner !== undefined && !pendingRemovals.has(owner) && nameplateMatches(owner, alias)) return owner;
    const host = nameplateHost(alias);
    if (host.ok) return host.value.unit;
    if (previous !== undefined && nameplateMatches(previous, alias)) return previous;
}

export function notifyTarget<Slot>(active: OwnedMap<string, ActivePlate<Slot>>, previous: string | undefined, target: string | undefined,
    onTargetChanged: ((this: void, slot: Slot, targeted: boolean) => void) | undefined) {
    if (onTargetChanged === undefined) return;
    const old = previous === undefined ? undefined : active.get(previous);
    const next = target === undefined ? undefined : active.get(target);
    if (old === undefined && next === undefined) return;
    batch(() => {
        if (old !== undefined) onTargetChanged(old.slot, false);
        if (next !== undefined) onTargetChanged(next.slot, true);
    });
}
