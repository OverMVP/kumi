import { ownedMap, ownedSet, type OwnedSet } from "../src/owned-collections";
import type { ActionButtonState } from "./action-state";
import { setActionRangeCheck } from "./action-read";

export function createActionIndex() {
    const occupied = ownedMap<number, OwnedSet<ActionButtonState>>();
    const rangeChecks = ownedMap<number, number>();
    const spellSlots = ownedMap<number, OwnedSet<number>>();
    const inventorySlots = ownedSet<number>();
    const chargeSlots = ownedSet<number>();
    const restrictedSlots = ownedMap<number, number>();

    function include(slots: OwnedSet<number>, slot: number, needed: boolean) {
        if (needed) slots.add(slot);
        else slots.delete(slot);
    }

    function forgetCounts(slot: number) {
        inventorySlots.delete(slot);
        chargeSlots.delete(slot);
        restrictedSlots.delete(slot);
    }

    function trackSpell(slot: number, previous: number | undefined, next: number | undefined) {
        if (previous === next) return;
        if (previous !== undefined) {
            const previousSlots = spellSlots.get(previous);
            previousSlots?.delete(slot);
            if (previousSlots?.size === 0) spellSlots.delete(previous);
        }
        if (next === undefined) return;
        let slots = spellSlots.get(next);
        if (slots === undefined) {
            slots = ownedSet<number>();
            spellSlots.set(next, slots);
        }
        slots.add(slot);
    }

    function retainRange(slot: number) {
        const count = rangeChecks.get(slot) ?? 0;
        if (count === 0) setActionRangeCheck(slot, true);
        rangeChecks.set(slot, count + 1);
    }

    function releaseRange(slot: number) {
        const count = rangeChecks.get(slot) ?? 0;
        if (count <= 1) {
            rangeChecks.delete(slot);
            setActionRangeCheck(slot, false);
        } else rangeChecks.set(slot, count - 1);
    }

    return {
        occupied, rangeChecks, spellSlots, inventorySlots, chargeSlots, restrictedSlots,
        include, forgetCounts, trackSpell, retainRange, releaseRange,
    };
}
