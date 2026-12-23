import { api, reveal, revealTable } from "../../wow/native";
declare function loadstring(this: void, source: string): (this: void) => void;
declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

loadstring(`
    local hidden = {}
    function issecretvalue(value) return value == hidden end
    C_LFGList = {
        GetAvailableCategories = function() return {2, 114} end,
        GetAvailableActivities = function(id, group)
            assert(id == 2 and group == nil)
            return {17, 26}
        end,
        GetSearchResultMemberCounts = function(id)
            if id == 12 then return hidden end
            return {TANK = 1, HEALER = 0, DAMAGER = hidden}
        end,
        GetSearchResultEncounterInfo = function() return {"First", hidden} end,
        GetAvailableLanguageSearchFilter = function() return {"enUS", "ruRU"} end,
        GetDefaultLanguageSearchFilter = function() return {ruRU = true} end,
        GetFilteredSearchResults = function() return 30, {11, 12} end,
        Search = function(id, flags, preferred, langs, cross, advanced, activities)
            assert(id == 2 and flags == 0 and preferred == 0 and langs == nil and cross == false)
            assert(advanced == nil and #activities == 2 and activities[2] == 26)
        end
    }
`)();

const finder = api.C_LFGList;
const categories = finder.GetAvailableCategories?.();
if (categories === undefined || categories[0] !== 2) error("category list");
const activities = finder.GetAvailableActivities?.(categories[0]);
finder.Search(2, 0, 0, undefined, false, undefined, activities);
const [total, ids] = finder.GetFilteredSearchResults();
const counts = revealTable(finder.GetSearchResultMemberCounts?.(ids[0]));
if (total !== 30 || ids.length !== 2 || reveal(counts?.TANK) !== 1 || reveal(counts?.HEALER) !== 0 ||
    reveal(counts?.DAMAGER) !== undefined || revealTable(finder.GetSearchResultMemberCounts?.(ids[1])) !== undefined)
    error("filtered IDs and readable counts");
const encounters = revealTable(finder.GetSearchResultEncounterInfo?.(ids[0]));
if (reveal(encounters?.[0]) !== "First" || reveal(encounters?.[1]) !== undefined) error("encounters");
if (finder.GetAvailableLanguageSearchFilter?.()?.[0] !== "enUS" ||
    finder.GetDefaultLanguageSearchFilter?.()?.ruRU !== true) error("language filters");
loadstring("C_LFGList.GetAvailableActivities = nil")();
if (finder.GetAvailableActivities?.(2) !== undefined) error("optional catalog");
print("Group finder catalog, search signature and restricted values ok");
