
import { fail, type Result } from "@kumi/core";
import { createStateStore, type StateStore } from "@kumi/state";
import { luaString, savedVariablesStorage } from "@kumi/wow";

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
const defaults = {
    ...appearance,
    slot1: "", slot2: "", slot3: "", slot4: "", slot5: "",
    slot6: "", slot7: "", slot8: "", slot9: "", slot10: "",
};
export type BarStore = StateStore<typeof defaults>;

export function openBarStore(): Result<BarStore> {
    return createStateStore(defaults, savedVariablesStorage({
        global: "__ADDON_DB__", key: "bar", defaults, isReady: () => true,
    }));
}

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
    // Number(name) can produce an invalid Lua number. Never send text, NaN, or infinity to a native ID parameter.
    if (luaString.match(text, "^[0-9]+$") === undefined) return undefined;
    const id = Number(text);
    return actionId(id) ? id : undefined;
}

export function readSlot(value: string): Action | undefined {
    const split = value.indexOf(":");
    if (split <= 0) return undefined;
    const kind = value.slice(0, split);
    const id = parseActionId(value.slice(split + 1));
    return actionKind(kind) && id !== undefined ? { kind, id } : undefined;
}

export function writeSlot(store: BarStore, index: number, action?: Action): Result<void> {
    const key = slotKeys[index];
    if (key === undefined) return fail("Choose a valid slot.");
    if (action !== undefined && !actionId(action.id)) return fail("Enter a positive action ID.");
    return store.set(key, action === undefined ? "" : action.kind + ":" + String(action.id));
}
