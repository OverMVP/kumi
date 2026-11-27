import { actionKind, parseActionId, type Action } from "./actions";
import { readSlotCount } from "./appearance";

export const slotKeys = ["slot1", "slot2", "slot3", "slot4", "slot5", "slot6", "slot7", "slot8", "slot9", "slot10"] as const;
type SlotKey = (typeof slotKeys)[number];

export function visibleSlotKey(index: number, count: number): SlotKey | undefined {
    const key = slotKeys[index];
    return key !== undefined && index < readSlotCount(count) ? key : undefined;
}

export function readSlot(value: string): Action | undefined {
    const split = value.indexOf(":");
    if (split <= 0) return undefined;
    const kind = value.slice(0, split);
    const id = parseActionId(value.slice(split + 1));
    return actionKind(kind) && id !== undefined ? { kind, id } : undefined;
}

export function encodeSlot(action?: Action): string {
    return action === undefined ? "" : action.kind + ":" + String(action.id);
}
