import { readEquippedItemLevel, readEquippedItemQuality, readInspectEquippedItemLevel, readItemLevelColor, readItemQualityColor,
    readPlayerEquippedItemLevel } from "../../wow/equipment-item-level";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function print(this: void, message: string): void;
declare function gearTestData(this: void, state: string): void;

loadstring(`
    local secret = {}
    local state = "ready"
    function issecretvalue(value) return rawequal(value, secret) end
    function gearTestData(nextState) state = nextState end
    function GetInventoryItemLink(unit, slot)
        if state == "restricted" then error("restricted inventory") end
        if state == "hidden" then return secret end
        if unit == "party4" and slot == 16 then return "item:123:456" end
    end
    C_Item = { GetDetailedItemLevelInfo = function(link)
        if link == "item:123:456" then
            if state == "missing" then return nil, false, 81 end
            return 97, false, 81
        end
    end, GetItemQualityByID = function(link)
        if link == "item:123:456" then
            if state == "unreadable-quality" then return secret end
            return 0
        end
    end, GetItemQualityColor = function(quality)
        if quality ~= 0 then error("expected poor quality") end
        if state == "restricted" then error("restricted color") end
        return 0.5, 0.5, 0.5, "ff808080"
    end }
    function GetAverageItemLevel()
        if state == "hidden" then return 120, secret end
        return 121, 93.5
    end
    function GetItemLevelColor()
        if state == "hidden" then return 0.6, secret, 1 end
        return 0.6, 0.2, 1
    end
    C_PaperDollInfo = { GetInspectItemLevel = function(unit)
        if state == "hidden" then return secret end
        if state == "missing" then return 0 end
        if unit == "party4" then return 76.25 end
    end }
`)();

function equal(label: string, value: number | undefined, expected: number | undefined) {
    if (value !== expected) error(label + ": expected " + String(expected) + ", got " + String(value));
}

equal("effective slot level", readEquippedItemLevel("party4", 16), 97);
equal("empty slot", readEquippedItemLevel("party4", 17), undefined);
equal("poor-quality item", readEquippedItemQuality("party4", 16), 0);
equal("poor-quality color", readItemQualityColor(0)?.[2], 0.5);
equal("native average item level color", readItemLevelColor()?.[1], 0.2);
equal("empty quality slot", readEquippedItemQuality("party4", 17), undefined);
equal("equipped average", readPlayerEquippedItemLevel(), 93.5);
equal("inspected average", readInspectEquippedItemLevel("party4"), 76.25);
gearTestData("missing");
equal("unpadded level", readEquippedItemLevel("party4", 16), undefined);
equal("inspection pending", readInspectEquippedItemLevel("party4"), undefined);
gearTestData("unreadable-quality");
equal("secret quality", readEquippedItemQuality("party4", 16), undefined);
gearTestData("hidden");
equal("secret link", readEquippedItemLevel("party4", 16), undefined);
equal("secret player average", readPlayerEquippedItemLevel(), undefined);
equal("secret channel invalidates the color", readItemLevelColor()?.[0], undefined);
equal("secret inspect average", readInspectEquippedItemLevel("party4"), undefined);
gearTestData("restricted");
equal("game rejects inventory read", readEquippedItemLevel("party4", 16), undefined);
equal("game rejects color read", readItemQualityColor(0)?.[0], undefined);
print("equipment-item-level: 17 passed");
