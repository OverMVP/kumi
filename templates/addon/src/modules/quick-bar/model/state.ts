
import { currentScope, fail, ok, serviceToken, type Result, type RuntimeScope } from "@kumi/core";
import { computed, createStore, defineStore, ref, type ReadonlyRef, type StoreStorage } from "@kumi/state";
import { actionAvailable, canEdit, clearActionCursor, readDroppedAction } from "../api/actions";

export type ActionKind = "item" | "spell" | "toy";
export type Action = { readonly kind: ActionKind; readonly id: number };

export interface Appearance {
    count: number;
    size: number;
    opacity: number;
    vertical: boolean;
    reducedMotion: boolean;
    x: number;
    y: number;
}

export const slotKeys = ["slot1", "slot2", "slot3", "slot4", "slot5", "slot6", "slot7", "slot8", "slot9", "slot10"] as const;
export type SlotKey = (typeof slotKeys)[number];

const appearance: Appearance = { count: 6, size: 40, opacity: 100, vertical: false, reducedMotion: false, x: 0, y: 145 };
export const quickBarDefaults = {
    ...appearance,
    slot1: "", slot2: "", slot3: "", slot4: "", slot5: "",
    slot6: "", slot7: "", slot8: "", slot9: "", slot10: "",
};
export type QuickBarState = typeof quickBarDefaults;

function bounded(value: number, fallback: number, min: number, max: number): number {
    return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback;
}

export function appearanceDefaults(): Appearance {
    return { ...appearance };
}

export function readAppearance(state: Appearance): Appearance {
    return {
        count: bounded(state.count, appearance.count, 1, 10),
        size: bounded(state.size, appearance.size, 26, 54),
        opacity: bounded(state.opacity, appearance.opacity, 30, 100),
        vertical: state.vertical,
        reducedMotion: state.reducedMotion,
        x: bounded(state.x, appearance.x, -700, 700),
        y: bounded(state.y, appearance.y, 0, 550),
    };
}

export function actionKind(kind: string): kind is ActionKind {
    return kind === "item" || kind === "spell" || kind === "toy";
}

export function actionId(id: number | undefined): id is number {
    return id !== undefined && Number.isFinite(id) && id > 0 && id <= 2147483647 && Math.floor(id) === id;
}

export function parseActionId(text: string): number | undefined {
    let id = 0;
    for (let index = 0; index < text.length; index += 1) {
        const digit = text.charCodeAt(index) - 48;
        if (digit < 0 || digit > 9) return undefined;
        id = id * 10 + digit;
        if (id > 2147483647) return undefined;
    }
    return actionId(id) ? id : undefined;
}

export function readSlot(value: string): Action | undefined {
    const split = value.indexOf(":");
    if (split <= 0) return undefined;
    const kind = value.slice(0, split);
    const id = parseActionId(value.slice(split + 1));
    return actionKind(kind) && id !== undefined ? { kind, id } : undefined;
}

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
            const key = slotKeys[index];
            if (key === undefined || index >= bounded(state.value.count, quickBarDefaults.count, 1, 10)) {
                return fail("Choose a visible slot.");
            }
            if (action !== undefined) {
                if (!actionId(action.id)) return fail("Enter a positive action ID.");
                if (!actionAvailable(action)) return fail(unavailable[action.kind]);
            }
            const value = action === undefined ? "" : action.kind + ":" + String(action.id);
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
