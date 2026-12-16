import type { OwnedSet } from "../src/owned-collections";
import type { ActionButtonState } from "./action-state";
import {
    readActionContents, readActionCooldown, readActionChargeCooldown, readActionHasCharges,
    readActionCount, readActionUsabilityInto, readActionInRange, isActionCurrent, isSpellOverlayed,
} from "./action-read";
import type { createActionIndex } from "./action-index";
import { has, CONTENTS, COUNT, CHARGES, COOLDOWN, USABLE, CURRENT, PROC, RANGE } from "./action-changes";

export function createActionPainter(index: ReturnType<typeof createActionIndex>) {
    const { occupied, inventorySlots, chargeSlots, restrictedSlots, include, forgetCounts, trackSpell } = index;
    const usability = { usable: true, noResource: false };

    function paint(state: ActionButtonState, slot: number, states: OwnedSet<ActionButtonState>, flags: number) {
        if (has(flags, CONTENTS)) {
            const contents = readActionContents(slot);
            state.setContents(contents.present, contents.texture, contents.label, contents.flyout);
            trackSpell(slot, state.spell, contents.spell);
            state.spell = contents.spell;
            state.inventory = contents.inventory || contents.uncertain;
            state.uncertain = contents.uncertain;
            include(inventorySlots, slot, state.inventory);
            if (!has(flags, COUNT)) flags += COUNT;
            if (!contents.present) {
                occupied.delete(slot);
                forgetCounts(slot);
                state.clear();
                return;
            }
            occupied.set(slot, states);
        } else if (!state.hasAction()) return;
        if (has(flags, CONTENTS) || has(flags, CHARGES)) {
            state.setChargeCapability(readActionHasCharges(slot));
            include(chargeSlots, slot, state.hasCharges !== false || state.uncertain);
        }
        if (has(flags, COOLDOWN)) {
            const recharge = state.hasCharges === false ? undefined : readActionChargeCooldown(slot);
            state.setTimers(readActionCooldown(slot), recharge);
        }
        if (has(flags, COUNT)) {
            const count = readActionCount(slot, state.inventory);
            state.count.value = count;
            // Only an ambiguous action needs its identity resolved again. A boxed
            // count can be refreshed without touching secret text or rebuilding the icon.
            if (state.uncertain) restrictedSlots.set(slot, CONTENTS + COOLDOWN);
            else if (state.hasCharges === undefined) restrictedSlots.set(slot, CHARGES + COUNT + COOLDOWN);
            else if (typeof count !== "string") restrictedSlots.set(slot, COUNT);
            else restrictedSlots.delete(slot);
        }
        if (has(flags, USABLE)) {
            readActionUsabilityInto(slot, usability);
            state.setUsability(usability.usable, usability.noResource);
        }
        if (has(flags, CURRENT)) state.current.value = isActionCurrent(slot);
        if (has(flags, PROC)) state.proc.value = state.spell !== undefined && isSpellOverlayed(state.spell);
        if (has(flags, RANGE)) state.inRange.value = readActionInRange(slot);
    }

    return paint;
}

// Two visible bars can resolve to the same page. Share the slot's native readings,
// including opaque cooldowns and counts, while retaining independent reactive state.
export function mirror(state: ActionButtonState, source: ActionButtonState, flags: number) {
    if (has(flags, CONTENTS)) {
        state.spell = source.spell;
        if (!source.hasAction()) {
            state.clear();
            return;
        }
        const visual = source.visual;
        state.setContents(true, visual.texture, visual.label, visual.flyout);
        state.inventory = source.inventory;
        state.uncertain = source.uncertain;
        state.setChargeCapability(source.hasCharges);
        state.count.value = source.count.value;
    } else {
        if (!source.hasAction()) return;
        if (has(flags, CHARGES)) state.setChargeCapability(source.hasCharges);
        if (has(flags, COUNT)) state.count.value = source.count.value;
    }
    if (has(flags, COOLDOWN)) state.setTimers(source.cooldown, source.recharge);
    if (has(flags, USABLE)) state.setUsability(source.usable.value, source.noResource.value);
    if (has(flags, CURRENT)) state.current.value = source.current.value;
    if (has(flags, PROC)) state.proc.value = source.proc.value;
    if (has(flags, RANGE)) state.inRange.value = source.inRange.value;
}
