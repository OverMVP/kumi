import { resetBagSellCursor, showBagSellCursor } from "../../wow/bag-merchant";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function mockMerchantState(this: void, tab: number, holding: boolean, combat: boolean): void;
declare function cursorWrites(this: void): number;

loadstring(`
    local shown, writes = true, 0
    local holding, combat = false, false
    MerchantFrame = {
        selectedTab = 1,
        IsForbidden = function() return false end,
        IsShown = function() return shown end,
    }
    function InCombatLockdown() return combat end
    function GetCursorInfo() if holding then return "item", 123 end end
    function ResetCursor() writes = writes + 1 end
    C_Container = { ShowContainerSellCursor = function(bag, slot)
        assert(bag == 0 and slot == 1)
        writes = writes + 1
    end }
    function mockMerchantState(tab, hasItem, locked)
        shown, MerchantFrame.selectedTab, holding, combat = tab > 0, tab, hasItem, locked
    end
    function cursorWrites() return writes end
`)();

function check(value: boolean, message: string) {
    if (!value) error(message);
}

check(showBagSellCursor(0, 1) && cursorWrites() === 1, "stock merchant cursor requested for the live slot");
mockMerchantState(2, false, false);
check(!showBagSellCursor(0, 1) && cursorWrites() === 1, "buyback skips the sale cursor");
mockMerchantState(1, true, false);
resetBagSellCursor();
check(!showBagSellCursor(0, 1) && cursorWrites() === 1, "a held item keeps its cursor");
mockMerchantState(1, false, true);
check(!showBagSellCursor(0, 1) && cursorWrites() === 1, "combat skips the sale cursor");
mockMerchantState(0, false, false);
resetBagSellCursor();
check(!showBagSellCursor(0, 1) && cursorWrites() === 2, "leaving the merchant resets the cursor");
print("Bag sale cursor validation and reset passed");
