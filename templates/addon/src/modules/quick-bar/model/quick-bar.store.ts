
import { currentScope, fail, ok, serviceToken, type Result, type RuntimeScope } from "@kumi/core";
import { computed, createStore, defineStore, ref, type ReadonlyRef, type StoreStorage } from "@kumi/state";
import { actionAvailable, canEdit, clearActionCursor, readDroppedAction } from "../api/actions";
import { actionId, type Action } from "../domain/actions";
import { appearanceDefaults, readAppearance, type Appearance } from "../domain/appearance";
import { encodeSlot, visibleSlotKey } from "../domain/slots";

export const quickBarDefaults = {
    ...appearanceDefaults(),
    slot1: "", slot2: "", slot3: "", slot4: "", slot5: "",
    slot6: "", slot7: "", slot8: "", slot9: "", slot10: "",
};
export type QuickBarState = typeof quickBarDefaults;

export interface BarStore {
    readonly appearance: Readonly<Appearance>;
    field<Key extends keyof QuickBarState>(this: void, key: Key): ReadonlyRef<QuickBarState[Key]>;
    snapshot(this: void): Readonly<QuickBarState>;
    assign(this: void, index: number, action?: Action): Result<void>;
    drop(this: void, index: number): Result<boolean>;
    patch(this: void, values: Partial<Appearance>): Result<void>;
    applyAppearance(this: void, values: Partial<Appearance>): Result<void>;
}

export type BarStoreFactory = (this: void, owner?: RuntimeScope) => BarStore;
export const QuickBarStore = serviceToken<BarStoreFactory>("quick-bar/store");

const unavailable = {
    item: "This item is not in your bags.",
    spell: "This spell is not in your spellbook.",
    toy: "This toy is not in your collection.",
};
const locked = fail("The action bar can only be edited outside combat.");
const inactive = fail("The action bar is not active.");

export function defineQuickBarStore(storage: StoreStorage<{ state: Readonly<QuickBarState> }>): BarStoreFactory {
    return defineStore("quick-bar", () => {
        const scope = currentScope();
        if (scope === undefined) throw new Error("Quick Bar store requires a scope");
        const owner = scope;
        const state = ref<Readonly<QuickBarState>>(quickBarDefaults);
        const appearance = computed(() => readAppearance(state.value));
        const { field, sync } = createStore<QuickBarState>(key => state.value[key]);

        function snapshot(this: void) {
            return state.value;
        }

        function commitFields(this: void, values: Partial<QuickBarState>): Result<void> {
            const previous = state.value;
            const keys = Object.keys(values) as (keyof QuickBarState)[];
            let changed = false;
            for (const key of keys) {
                if (previous[key] !== values[key]) {
                    changed = true;
                    break;
                }
            }
            if (!changed) return ok(undefined);
            state.value = { ...previous, ...values };
            for (const key of keys) if (previous[key] !== values[key]) sync(key);
            return ok(undefined);
        }

        function assign(this: void, index: number, action?: Action): Result<void> {
            if (!owner.isActive()) return inactive;
            if (!canEdit()) return locked;
            const key = visibleSlotKey(index, state.value.count);
            if (key === undefined) {
                return fail("Choose a visible slot.");
            }
            if (action !== undefined) {
                if (!actionId(action.id)) return fail("Enter a positive action ID.");
                if (!actionAvailable(action)) return fail(unavailable[action.kind]);
            }
            const value = encodeSlot(action);
            const previous = state.value;
            if (previous[key] === value) return ok(undefined);
            return owner.protect(() => {
                state.value = { ...previous, [key]: value };
                sync(key);
            });
        }

        function drop(this: void, index: number): Result<boolean> {
            if (!owner.isActive()) return inactive;
            const action = readDroppedAction();
            if (action === undefined) return ok(false);
            const saved = assign(index, action);
            if (!saved.ok) return saved;
            clearActionCursor();
            return ok(true);
        }

        function applyAppearance(this: void, values: Partial<Appearance>): Result<void> {
            if (!owner.isActive()) return inactive;
            const saved = owner.protect(() => commitFields(readAppearance({ ...state.value, ...values })));
            return saved.ok ? saved.value : saved;
        }

        function patch(this: void, values: Partial<Appearance>): Result<void> {
            return canEdit() ? applyAppearance(values) : locked;
        }

        return { state, appearance, field, snapshot, assign, drop, patch, applyAppearance };
    }, { persist: { pick: ["state"], storage } });
}
