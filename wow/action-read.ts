import type { NativeCooldown } from "../src/elements";
import { formatCompactAmount } from "../utils/format";
import { api, isSecret, reveal } from "./native";
import { cooldownDuration } from "./cooldown-duration";

export type ActionCount = string | { readonly nativeText: string };
export interface ActionUsability {
    readonly usable: boolean;
    readonly noResource: boolean;
}

export function hasAction(this: void, slot: number): boolean {
    return reveal(api.C_ActionBar.HasAction(slot)) === true;
}

export function readActionTexture(this: void, slot: number): number | undefined {
    const texture = reveal(api.C_ActionBar.GetActionTexture(slot));
    return typeof texture === "number" && texture > 0 ? texture : undefined;
}

/** Charges, item counts and stack text as the client formats them for an action button. */
export function readActionCount(this: void, slot: number, inventory: boolean): ActionCount {
    const read = inventory ? api.GetActionInfo : undefined;
    if (read !== undefined) {
        const [kind, rawId] = read(slot);
        const id = reveal(rawId);
        if (reveal(kind) === "item" && typeof id === "number" && id > 0) {
            const count = reveal(api.C_Item?.GetItemCount?.(id, false, true));
            if (typeof count === "number" && Number.isFinite(count)) return count > 0 ? formatCompactAmount(count) : "";
        }
    }
    const text = api.C_ActionBar.GetActionDisplayCount(slot);
    // The native FontString can display the already formatted combat count as-is.
    if (isSecret(text)) return { nativeText: text as string };
    return typeof text === "string" ? text : "";
}

export function readActionText(this: void, slot: number): string | undefined {
    const text = reveal(api.C_ActionBar.GetActionText(slot));
    return typeof text === "string" && text.length > 0 ? text : undefined;
}

// Blizzard supplies a duration object even for idle actions. Clear a finished swipe
// once, then leave idle buttons alone. Restricted durations still go to the widget.
function actionTimer(duration: Parameters<typeof cooldownDuration>[0]): NativeCooldown | undefined {
    if (duration === undefined) return;
    if (typeof duration.IsZero === "function" && reveal(duration.IsZero()) === true) return;
    return cooldownDuration(duration);
}

export function readActionCooldown(this: void, slot: number): NativeCooldown | undefined {
    return actionTimer(api.C_ActionBar.GetActionCooldownDuration(slot));
}

export function readActionChargeCooldown(this: void, slot: number): NativeCooldown | undefined {
    return actionTimer(api.C_ActionBar.GetActionChargeDuration(slot));
}

/** A missing API or restricted charge count leaves the capability unknown. */
export function readActionHasCharges(this: void, slot: number): boolean | undefined {
    const readCharges = api.C_ActionBar.GetActionCharges;
    if (typeof readCharges !== "function") return undefined;
    const raw = readCharges(slot);
    const charges = reveal(raw);
    if (charges === undefined) return isSecret(raw) ? undefined : false;
    const max = reveal(charges.maxCharges);
    return typeof max === "number" && Number.isFinite(max) ? max > 0 : undefined;
}

/** Whether the main cooldown is running beyond the global cooldown. Unreadable states count as running. */
export function isActionCoolingDown(this: void, slot: number): boolean {
    const info = reveal(api.C_ActionBar.GetActionCooldown(slot));
    if (info === undefined) return true;
    const active = reveal(info.isActive);
    const global = reveal(info.isOnGCD);
    return active !== false && global !== true;
}

/** @internal The dispatcher owns its scratch result. Never retain it on a button. */
export function readActionUsabilityInto(this: void, slot: number, result: { usable: boolean; noResource: boolean }) {
    const [usable, noResource] = api.C_ActionBar.IsUsableAction(slot);
    result.usable = reveal(usable) !== false;
    result.noResource = reveal(noResource) === true;
}

export function readActionUsability(this: void, slot: number): ActionUsability {
    const result = { usable: true, noResource: false };
    readActionUsabilityInto(slot, result);
    return result;
}

/** Undefined when the action has no range or the client cannot tell. */
export function readActionInRange(this: void, slot: number): boolean | undefined {
    return reveal(api.C_ActionBar.IsActionInRange(slot));
}

export function setActionRangeCheck(this: void, slot: number, enabled: boolean): void {
    api.C_ActionBar.EnableActionRangeCheck(slot, enabled);
}

export function isActionCurrent(this: void, slot: number): boolean {
    const ui = api.C_ActionBar;
    return reveal(ui.IsCurrentAction(slot)) === true || reveal(ui.IsAutoRepeatAction(slot)) === true;
}

export function readActionSpell(this: void, slot: number): number | undefined {
    const spell = reveal(api.C_ActionBar.GetSpell(slot));
    return typeof spell === "number" && spell > 0 ? spell : undefined;
}

/** Macros and unreadable actions can resolve to either an item or a spell. */
export function readActionKind(this: void, slot: number) {
    const read = api.GetActionInfo;
    if (read === undefined) return;
    const [kind] = read(slot);
    return reveal(kind);
}

export function usesInventoryCount(this: void, slot: number): boolean {
    const bar = api.C_ActionBar;
    return reveal(bar.IsConsumableAction?.(slot)) !== false || reveal(bar.IsStackableAction?.(slot)) !== false;
}

export function isSpellOverlayed(this: void, spell: number): boolean {
    return reveal(api.C_SpellActivationOverlay?.IsSpellOverlayed(spell)) === true;
}

export interface ActionSlotSnapshot {
    readonly present: boolean;
    readonly texture?: number;
    readonly spell?: number;
    readonly label: string;
    readonly flyout: boolean;
    readonly inventory: boolean;
    readonly uncertain: boolean;
}

export function readActionContents(this: void, slot: number): ActionSlotSnapshot {
    if (!hasAction(slot)) return { present: false, label: "", flyout: false, inventory: false, uncertain: false };
    const kind = readActionKind(slot);
    return {
        present: true,
        texture: readActionTexture(slot),
        spell: readActionSpell(slot),
        label: readActionText(slot) ?? "",
        flyout: kind === "flyout",
        inventory: kind === "item" || (kind === "spell" && usesInventoryCount(slot)),
        uncertain: kind !== "item" && kind !== "spell" && kind !== "flyout",
    };
}

export function readBindingKeys(this: void, command: string): readonly string[] {
    const read = api.GetBindingKey;
    if (read === undefined) return [];
    const [first, second] = read(command);
    const keys: string[] = [];
    const one = reveal(first);
    const two = reveal(second);
    if (typeof one === "string" && one.length > 0) keys.push(one);
    if (typeof two === "string" && two.length > 0) keys.push(two);
    return keys;
}

/** The client's localized, abbreviated name for a key, such as "s-1" for SHIFT-1. */
export function readKeyText(this: void, key: string): string {
    const text = reveal(api.GetBindingText?.(key, "KEY_", true));
    return typeof text === "string" && text.length > 0 ? text : key;
}
