import { api, reveal } from "../../wow/native";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;

function verify(this: void): void {
    const item = api.GetQuestLogSpecialItemInfo;
    const achievement = api.GetAchievementInfo;
    const count = api.GetAchievementNumCriteria;
    const criterion = api.GetAchievementCriteriaInfo;
    if (!item || !achievement || !count || !criterion) return;
    const [link, icon, charges, show] = item(8);
    if (reveal(link) !== "item:42" || icon !== 123 || charges !== 3 || show !== false) error("Quest log item");
    const [id, title, , , , , , description, , , , , mine] = achievement(61);
    if (id !== 61 || title !== "Scout" || description !== "Explore" || mine !== true) error("Achievement fields");
    if (count(61) !== 1) error("Criterion count");
    const [label, , done, current, required] = criterion(61, 1);
    if (label !== "Places" || done !== false || current !== 3 || required !== 4) error("Criterion tuple");
}

verify();
loadstring(`
    function GetQuestLogSpecialItemInfo(index)
        assert(index == 8)
        return "item:42", 123, 3, false
    end
    function GetAchievementInfo(id)
        return id, "Scout", 10, true, nil, nil, nil, "Explore", 0, 123, "", false, true
    end
    function GetAchievementNumCriteria(id) assert(id == 61); return 1 end
    function GetAchievementCriteriaInfo(id, index)
        assert(id == 61 and index == 1)
        return "Places", 7, false, 3, 4
    end
`)();
verify();
print("quest-tracking: all checks passed");
