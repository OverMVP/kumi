import { rawField } from "./lua-table";
import { api, isSecret, reveal } from "./native";

type CVarBool = (this: void, name: string) => boolean | undefined;

function restricted(kind: number | undefined): boolean {
    if (kind === undefined) return false;
    const actions = api.C_RestrictedActions;
    const inactive = api.Enum?.AddOnRestrictionState?.Inactive;
    if (inactive !== undefined && actions?.GetAddOnRestrictionState) {
        return reveal(actions.GetAddOnRestrictionState(kind)) !== inactive;
    }
    const active = actions?.IsAddOnRestrictionActive;
    return active !== undefined && reveal(active(kind)) !== false;
}

/** Whether chat-backed data may be hidden, including a restriction that is starting. */
export function isChatMessagingLocked(this: void): boolean {
    const locked = api.C_ChatInfo?.InChatMessagingLockdown;
    if (locked !== undefined && reveal(locked()) !== false) return true;
    const types = api.Enum?.AddOnRestrictionType;
    return types !== undefined && (restricted(types.Chat) || restricted(types.Encounter)
        || restricted(types.ChallengeMode) || restricted(types.PvPMatch));
}

/** Read ADDON_RESTRICTION_STATE_CHANGED before getters catch up. Recheck all restrictions after a release. */
export function chatRestrictionChange(this: void, type: number, state: number): "block" | "recheck" | undefined {
    const kind = reveal(type);
    const types = api.Enum?.AddOnRestrictionType;
    if (kind === undefined) return "block";
    if (!types || (kind !== types.Chat && kind !== types.Encounter && kind !== types.ChallengeMode && kind !== types.PvPMatch)) {
        return undefined;
    }
    const inactive = api.Enum?.AddOnRestrictionState?.Inactive;
    return inactive !== undefined && reveal(state) === inactive ? "recheck" : "block";
}

/** Check lockdown and the forced addon chat restriction immediately before an addon send. */
export function isAddonChatRestricted(this: void): boolean {
    if (isChatMessagingLocked()) return true;
    const get = api.C_CVar?.GetCVarBool ?? rawField<CVarBool>(api, "GetCVarBool");
    const value = get?.("addonChatRestrictionsForced");
    return isSecret(value) || value === true;
}
