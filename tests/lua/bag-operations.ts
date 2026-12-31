import { pickUpMerchantBagSlot, readBagVendorOffer, readBagVendorSoldCount, readJunkVendorOffers, sellBagVendorOffer } from "../../wow/bag-merchant";
import { requestPhysicalBagSort } from "../../wow/bag-operations";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function mockState(this: void, key: string, value: string | number | boolean): void;
declare function calls(this: void, action: string): number;

loadstring(`
    local state = { merchant = true, quantity = 2, id = 100, guid = "first", refund = 0, family = 0 }
    local count = { sale = 0, bags = 0, bank = 0, pickup = 0, quest = 0 }
    local secret = {}
    function mockState(key, value)
        state[key] = value
        if key == "tab" then MerchantFrame.selectedTab = value end
    end
    function calls(action) return count[action] end
    function issecretvalue(value) return value == secret end
    function InCombatLockdown() return state.combat == true end
    function GetCursorInfo() if state.cursor then return "item", 100 end end
    NUM_TOTAL_EQUIPPED_BAG_SLOTS = 0
    Enum = { BagIndex = { Backpack = 0 }, BankType = { Character = 0 }, BagSlotFlags = { ExcludeJunkSell = 2 } }
    MerchantFrame = { selectedTab = 1, IsForbidden = function() return false end, IsShown = function() return state.merchant end }
    C_Bank = {
        CanViewBank = function() return state.bank == true end,
        CanUseBank = function() return state.bank == true end,
        FetchPurchasedBankTabIDs = function() return { 7 } end,
    }
    ItemLocation = { CreateFromBagAndSlot = function(_, bag, slot) return { bag = bag, slot = slot } end }
    C_Item = {
        GetItemGUID = function() if not state.noGuid then return state.guid end end,
        GetItemInfo = function()
            return "Cloth scraps", "link", 0, 1, 1, "", "", 20, "", 42, 13, 15, 0, 0, 0, false, false
        end,
    }
    C_EquipmentSet = {
        GetEquipmentSetIDs = function() return state.set and { 4 } or {} end,
        GetItemIDs = function() return { [16] = state.id } end,
    }
    C_Container = {
        GetContainerNumSlots = function() if not state.missing then return 1 end end,
        GetContainerNumFreeSlots = function() return 0, state.family end,
        GetBagName = function() return "Bag" end,
        GetBackpackSellJunkDisabled = function() return state.exclude == true end,
        GetBagSlotFlag = function() return state.exclude == true end,
        PickupContainerItem = function(bag, slot) assert(bag == 0 and slot == 1); count.pickup = count.pickup + 1 end,
        GetContainerItemInfo = function(bag)
            if bag ~= 0 then return end
            if state.readError then error("slot changed") end
            if state.opaque then return secret end
            if state.secretLock then return { itemID = state.id, isLocked = secret } end
            if state.secretId then return { itemID = secret, isLocked = false } end
            if state.noLock then return { itemID = state.id } end
            if state.quantity ~= 0 then
                return { itemID = state.id, itemName = "Cloth scraps", hyperlink = "link", stackCount = state.quantity,
                    quality = 0, isLocked = state.locked == true, hasNoValue = false }
            end
        end,
        GetContainerItemPurchaseInfo = function() if state.refund > 0 then return { refundSeconds = state.refund } end end,
        GetContainerItemQuestInfo = function() count.quest = count.quest + 1; return { isQuestItem = state.quest == true } end,
        UseContainerItem = function(bag, slot)
            assert(bag == 0 and slot == 1 and state.merchant and not state.combat and not state.cursor)
            count.sale = count.sale + 1
        end,
        SortBags = function() count.bags = count.bags + 1 end,
        SortBank = function(kind) assert(kind == 0); count.bank = count.bank + 1 end,
    }
`)();

let count = 0;
function check(this: void, condition: boolean, problem: string) {
    count += 1;
    if (!condition) error(problem);
}

check(requestPhysicalBagSort("bags").ok && calls("bags") === 1, "The client organizes ordinary bag inventory");
check(!requestPhysicalBagSort("bank").ok && calls("bank") === 0, "A closed bank cannot be sorted");
mockState("bank", true);
check(requestPhysicalBagSort("bank").ok && calls("bank") === 1, "Personal bank uses the character bank type");
mockState("locked", true);
check(!requestPhysicalBagSort("bags").ok && calls("bags") === 1, "Pending item changes defer sorting");
mockState("locked", false);
for (const state of ["opaque", "secretLock", "secretId", "noLock", "missing", "cursor", "combat", "readError"]) {
    mockState(state, true);
    check(!requestPhysicalBagSort("bags").ok && calls("bags") === 1, "Do not sort when blocked by " + state);
    mockState(state, false);
}
check(requestPhysicalBagSort("bags").ok && calls("bags") === 2, "A fresh request can recover from a failed read");
check(calls("quest") === 0, "Sort checks do not read display metadata");

const initial = readBagVendorOffer(0, 1, true);
if (!initial.ok || initial.value === undefined) error("Readable unprotected junk should have a quote");
const offer = initial.value;
check(offer.count === 2 && offer.unitPrice === 13 && offer.guid === "first", "The quote uses current stack and item identity");
const preserved = readJunkVendorOffers(id => id === offer.itemId);
check(preserved.ok && preserved.value.length === 0, "An application can exclude its pinned and protected items");
mockState("family", 4);
const special = readJunkVendorOffers(() => false);
check(special.ok && special.value.length === 0, "Specialty bags are omitted from bulk sales");
mockState("family", 0);
mockState("refund", 42);
const refundable = readJunkVendorOffers(() => false);
check(refundable.ok && refundable.value.length === 0, "An active refund is preserved");
mockState("refund", 0);
mockState("set", true);
check(!sellBagVendorOffer(offer, true).ok && calls("sale") === 0, "A new equipment set blocks a prepared sale");
mockState("set", false);
mockState("exclude", true);
check(!sellBagVendorOffer(offer, true).ok && calls("sale") === 0, "A new backpack exclusion blocks a prepared sale");
mockState("exclude", false);
mockState("tab", 2);
check(!sellBagVendorOffer(offer).ok && calls("sale") === 0, "Buyback never accepts inventory sales");
mockState("tab", 1);
mockState("noGuid", true);
const anonymous = readBagVendorOffer(0, 1);
check(anonymous.ok && anonymous.value !== undefined && !sellBagVendorOffer(anonymous.value, false, true).ok,
    "Two unknown identities cannot satisfy a delayed confirmation");
mockState("noGuid", false);
check(!pickUpMerchantBagSlot(0, 1, 200).ok && calls("pickup") === 0, "A different live item cannot reuse a displayed pickup action");
check(pickUpMerchantBagSlot(0, 1, 100).ok && calls("pickup") === 1, "The verified current item can be picked up");
mockState("cursor", true);
check(!sellBagVendorOffer(offer, true).ok && !requestPhysicalBagSort("bags").ok, "Cursor payload blocks sales and physical sorting");
mockState("cursor", false);
mockState("combat", true);
check(!sellBagVendorOffer(offer).ok && calls("sale") === 0, "Combat blocks a confirmed manual sale");
mockState("combat", false);
mockState("guid", "replacement");
check(!sellBagVendorOffer(offer).ok && calls("sale") === 0, "An identical-looking replacement stack cannot reuse a confirmation");
mockState("guid", "first");
mockState("merchant", false);
check(!sellBagVendorOffer(offer).ok, "Closing the merchant invalidates a prepared sale");
mockState("merchant", true);
check(sellBagVendorOffer(offer).ok && calls("sale") === 1, "A valid confirmation sends one native request");
check(readBagVendorSoldCount(offer) === 0, "An unchanged slot has not acknowledged the sale");
mockState("opaque", true);
check(readBagVendorSoldCount(offer) === 0, "An opaque result does not count as sold");
mockState("opaque", false);
mockState("quantity", 0);
check(readBagVendorSoldCount(offer) === 2, "A cleared slot acknowledges the quoted stack");
print("bag-operations: " + count + " checks passed");
