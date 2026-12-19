import { readLootReceipt } from "../../wow/loot-receipt";
import { readLootWindowItems } from "../../wow/loot-window";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;

loadstring(`
    local hidden = {}
    function hiddenLootValue() return hidden end
    function UnitGUID() return "Player-1" end
    LOOT_ITEM_SELF = "Ваша добыча: %s."
    LOOT_ITEM_SELF_MULTIPLE = "Ваша добыча: %1$sx%2$d."
    LOOT_ITEM_PUSHED_SELF = "You receive item: %s."
    function issecretvalue(value) return value == hidden end
    function GetNumLootItems() return 8 end
    function GetLootSlotLink(i)
        if i == 2 then return hidden end
        if i == 3 then return "|Hcurrency:42|h[Token]|h" end
        return "|Hitem:765:0|h[Silverleaf]|h"
    end
    function GetLootSlotInfo(i)
        if i == 4 then return 123, "Silverleaf", hidden end
        return 123, i == 1 and hidden or "Silverleaf", 2
    end
    function GetLootSourceInfo(i)
        if i == 1 then return "GameObject-1", 2 end
        if i == 5 then return "GameObject-2", 1, "GameObject-3", 1 end
        if i == 6 then return hidden, 2 end
        if i == 8 then return "GameObject-4", hidden end
    end
`)();
declare function hiddenLootValue(this: void): never;
const link = "|cffffffff|Hitem:765:0|h[Silverleaf]|h|r";
const msg = "Ваша добыча: " + link + "x2.";
const receipt = readLootReceipt(msg, 5, "Player-1");
if (receipt?.quantity !== 2 || receipt.itemId !== 765 || receipt.name !== "Silverleaf" || receipt.line !== 5) error("Indexed format");
if (readLootReceipt("You receive item: " + link + ".", 0, "")?.quantity !== 1) error("Pushed self-loot");
if (readLootReceipt(msg, 5, "Player-2") !== undefined) error("Unrelated sender");
if (readLootReceipt("Someone receives " + link + ".", 7, "") !== undefined) error("Unrelated chat message");
if (readLootReceipt(msg, hiddenLootValue(), "")?.line !== undefined) error("Opaque line numbers");
if (readLootReceipt(hiddenLootValue(), 9, "") !== undefined) error("Opaque message");
if (readLootReceipt(msg, 10, hiddenLootValue()) !== undefined) error("Opaque sender");
const read = readLootWindowItems();
if (!read.ok) error("Loot not available");
if (read.ok) {
    const rows = read.value;
    if (rows.length !== 5) error("Only readable item slots should be captured");
    if (rows[0].itemId !== 765 || rows[0].slot !== 1 || rows[0].source !== "GameObject-1" || rows[0].quantity !== 2 ||
        rows[0].name !== undefined || rows[0].ambiguous) error("Unexpected single-source item");
    if (!rows[1].ambiguous || rows[1].source !== undefined) error("Mixed loot must not inherit the first source");
    if (!rows[2].ambiguous || rows[2].source !== undefined) error("A hidden source must stay ambiguous");
    if (!rows[4].ambiguous || rows[4].source !== undefined) error("Hidden amounts cannot prove single-source loot");
    if (rows[3].source !== undefined || rows[3].ambiguous) error("Missing source is distinct from hidden loot");
}
loadstring("GetNumLootItems = function() return 0 end")();
const empty = readLootWindowItems();
if (!empty.ok || empty.value.length !== 0) error("Closing the window must not replay old slots");
loadstring("GetLootSlotLink = nil")();
if (readLootWindowItems().ok) error("Unsupported client should report unavailable slots");
