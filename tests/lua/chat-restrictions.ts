import { chatRestrictionChange, isAddonChatRestricted, isChatMessagingLocked } from "../../wow/chat-restrictions";

declare function loadstring(this: void, source: string): (this: void) => void;
declare function error(this: void, message: string): never;

function check(read: boolean, send: boolean) {
    if (isChatMessagingLocked() !== read || isAddonChatRestricted() !== send) error("Unexpected chat restriction");
}

loadstring(`
    secret = {}
    function issecretvalue(value) return value == secret end
    locked = false
    forced = false
    C_ChatInfo = {InChatMessagingLockdown = function() return locked end}
    C_CVar = {GetCVarBool = function(name) assert(name == "addonChatRestrictionsForced"); return forced end}
`)();
check(false, false);
loadstring("forced = true")();
check(false, true);
loadstring("forced = secret")();
check(false, true);
loadstring("forced = nil; locked = secret")();
check(true, true);
loadstring("locked = true")();
check(true, true);
loadstring(`
    locked = false
    Enum = {
        AddOnRestrictionType = {Chat = 5, Encounter = 1, ChallengeMode = 2, PvPMatch = 3, Map = 4, Combat = 0},
        AddOnRestrictionState = {Inactive = 0, Activating = 1, Active = 2}
    }
    state = {[4] = 2, [0] = 2}
    C_RestrictedActions = {
        GetAddOnRestrictionState = function(kind) return state[kind] or 0 end,
        IsAddOnRestrictionActive = function(kind) return state[kind] == 2 end,
    }
`)();
check(false, false);
// The notification can precede enforcement. Combat and map events alone leave chat readable.
if (chatRestrictionChange(0, 1) !== undefined || chatRestrictionChange(4, 2) !== undefined) error("Unrelated state");
for (const kind of [1, 2, 3, 5]) {
    if (chatRestrictionChange(kind, 1) !== "block" || chatRestrictionChange(kind, 2) !== "block") error("Early block");
    if (chatRestrictionChange(kind, 0) !== "recheck") error("Release hint");
}
loadstring("state[1] = 1")();
check(true, true);
loadstring("state[1] = 0; state[2] = 2")();
check(true, true);
loadstring("state[2] = 0; state[3] = 2; C_RestrictedActions.GetAddOnRestrictionState = nil")();
check(true, true);
loadstring("state[3] = 0; state[5] = 2")();
check(true, true);
loadstring("C_RestrictedActions = nil; C_CVar = nil; C_ChatInfo = nil; Enum = nil")();
check(false, false);
loadstring("function GetCVarBool(name) return true end")();
check(false, true);
