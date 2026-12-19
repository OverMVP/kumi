import { api, readUnitNames, reveal, revealTable } from "@kumi/wow";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

loadstring(`
    Enum = Enum or {}
    Enum.GameRule = nil
    RegionalUniqueNamesEnabled = nil
    function UnitName() return "Lysa", "North" end
`)();
check(readUnitNames("player").fullName === undefined, "A realm suffix is not a surname");
check(api.Enum?.GameRule === undefined, "No realm rules on this client");

loadstring(`
    local hidden = {}
    function issecretvalue(value) return rawequal(value, hidden) end
    function RegionalUniqueNamesEnabled() return true end
    Enum.GameRule = {PvPRuleset=11, RPRuleset=12, HardcoreRuleset=13}
    C_GameRules = {IsGameRuleActive=function(key)
        if key == 11 then return false end
        if key == 12 then return true end
        return hidden
    end}
`)();
check(readUnitNames("player").fullName === "Lysa North", "Regional names allow a surname");
const keys = revealTable(api.Enum?.GameRule);
check(reveal(api.C_GameRules.IsGameRuleActive(keys?.PvPRuleset)) === false, "A readable inactive rule stays false");
check(reveal(api.C_GameRules.IsGameRuleActive(keys?.RPRuleset)) === true, "An active rule stays true");
check(reveal(api.C_GameRules.IsGameRuleActive(keys?.HardcoreRuleset)) === undefined, "An unreadable rule stays unknown");
