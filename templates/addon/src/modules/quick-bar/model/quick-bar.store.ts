import { currentScope, fail, ok, serviceToken, type Result } from "@kumi/core";
import { computed, defineStore, ref, watch, type StoreStorage } from "@kumi/state";
import { actionAvailable, canEdit, clearActionCursor, readDroppedAction } from "../api/actions";
import { actionId, type Action } from "../domain/actions";
import { DEFAULT_APPEARANCE, readAppearance, type Appearance } from "../domain/appearance";
import { encodeSlot, visibleSlotKey } from "../domain/slots";

export const QUICK_BAR_DEFAULTS = {
    ...DEFAULT_APPEARANCE,
    slot1: "", slot2: "", slot3: "", slot4: "", slot5: "",
    slot6: "", slot7: "", slot8: "", slot9: "", slot10: "",
};
export type QuickBarState = typeof QUICK_BAR_DEFAULTS;

const UNAVAILABLE_ACTION_TEXT = {
    item: "This item is not in your bags.",
    spell: "This spell is not in your spellbook.",
    toy: "This toy is not in your collection.",
};
const COMBAT_LOCKED = fail("The action bar can only be edited outside combat.");
const STORE_INACTIVE = fail("The action bar is not active.");

export function defineQuickBarStore(storage: StoreStorage<{ state: Readonly<QuickBarState> }>) {
    return defineStore("quick-bar", () => {
        const scope = currentScope();
        if (scope === undefined) throw new Error("Quick Bar store requires a scope");
        const owner = scope;
        const state = ref<Readonly<QuickBarState>>(QUICK_BAR_DEFAULTS);
        const select = <Key extends keyof QuickBarState>(key: Key) => computed(() => state.value[key]);
        function update(values: Partial<QuickBarState>) {
            state.value = { ...state.value, ...values };
        }
        const count = select("count");
        const selectedSlot = ref(0);

        watch(() => count.value, next => {
            if (next.ok && selectedSlot.value >= next.value) selectedSlot.value = next.value - 1;
        });

        function assign(this: void, index: number, action?: Action): Result<void> {
            if (!owner.isActive()) return STORE_INACTIVE;
            if (!canEdit()) return COMBAT_LOCKED;
            const previous = state.value;
            const key = visibleSlotKey(index, previous.count);
            if (key === undefined) return fail("Choose a visible slot.");
            if (action !== undefined) {
                if (!actionId(action.id)) return fail("Enter a positive action ID.");
                if (!actionAvailable(action)) return fail(UNAVAILABLE_ACTION_TEXT[action.kind]);
            }
            const value = encodeSlot(action);
            if (previous[key] === value) return ok(undefined);
            return owner.protect(() => { update({ [key]: value }); });
        }

        function drop(this: void, index: number): Result<boolean> {
            if (!owner.isActive()) return STORE_INACTIVE;
            const action = readDroppedAction();
            if (action === undefined) return ok(false);
            const saved = assign(index, action);
            if (!saved.ok) return saved;
            clearActionCursor();
            return ok(true);
        }

        function updateAppearance(this: void, values: Partial<Appearance>): Result<void> {
            if (!owner.isActive()) return STORE_INACTIVE;
            if (!canEdit()) return COMBAT_LOCKED;
            return owner.protect(() => { update(readAppearance({ ...state.value, ...values })); });
        }

        return {
            state, selectedSlot, assign, drop, updateAppearance,
            count, size: select("size"), opacity: select("opacity"),
            vertical: select("vertical"), reducedMotion: select("reducedMotion"), x: select("x"), y: select("y"),
            slot1: select("slot1"), slot2: select("slot2"), slot3: select("slot3"), slot4: select("slot4"), slot5: select("slot5"),
            slot6: select("slot6"), slot7: select("slot7"), slot8: select("slot8"), slot9: select("slot9"), slot10: select("slot10"),
        };
    }, { persist: { pick: ["state"], storage } });
}

export type BarStoreFactory = ReturnType<typeof defineQuickBarStore>;
export type BarStore = ReturnType<BarStoreFactory>;
export const QuickBarStore = serviceToken<BarStoreFactory>("quick-bar/store");
