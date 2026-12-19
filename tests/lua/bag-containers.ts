import { fail } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { readBagContainer, readBagContainerDelta, readBagItemLocation, readBagSlot, readBagSlotCooldown } from "../../wow/bag-containers";
import { pickUpMerchantBagSlot } from "../../wow/bag-merchant";
import { withReactiveScope } from "../../src/reactive-scope";
import { useBackpack } from "../../examples/backpack";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function holdBagItem(this: void, held: boolean): void;
declare function lastBagPickup(this: void): number;
declare function backpackReads(this: void): number;

loadstring(`
    local secret, inaccessible = {}, {}
    function issecretvalue(value) return value == secret end
    ItemLocation = {}
    function ItemLocation:CreateFromBagAndSlot(bag, slot)
        if slot == 4 then error("missing") end
        return { bag=bag,slot=slot }
    end
    C_Item = { GetItemGUID = function(loc)
        if loc.slot == 3 then return secret end
        if loc.bag == 0 and loc.slot == 1 then return "Item-123-456" end
    end }
    function canaccesstable(value) return value ~= inaccessible end
    local cursor, pickupSlot
    function InCombatLockdown() return false end
    function GetCursorInfo() return cursor end
    function holdBagItem(held) cursor = held and "item" or nil end
    function lastBagPickup() return pickupSlot end
    local reads = 0
    function backpackReads() return reads end
    MerchantFrame = {
        IsForbidden = function() return false end,
        IsShown = function() return true end,
    }
    Enum = { BagIndex = { Keyring = -2 } }
    function GetKeyRingSize() return 2 end
    C_Container = {
        GetContainerNumSlots = function(bag)
            if bag == 0 then reads = reads + 1 end
            if bag == 4 then return secret end
            return 9
        end,
        GetContainerNumFreeSlots = function() return 1, 0 end,
        GetBagName = function() return "Backpack" end,
        PickupContainerItem = function(bag, slot)
            assert(bag == 0)
            pickupSlot = slot
        end,
        GetContainerItemInfo = function(_, slot)
            if slot == 1 then
                return { itemID = 6256, itemName = "Fishing Pole", stackCount = 1, isLocked = false, quality = secret }
            elseif slot >= 6 then
                return { itemID = 6257 }
            elseif slot == 3 then
                return secret
            elseif slot == 4 then
                return inaccessible
            elseif slot == 5 then
                return { itemID = secret, iconFileID = 132932 }
            end
        end,
        GetContainerItemCooldown = function(bag, slot)
            assert(bag == 0)
            if slot == 1 then return 42, 18, 1 end
            if slot == 2 then return 42, 18, 0 end
            if slot == 3 then return secret, 18, 1 end
            return 0, 0, 1
        end,
        GetContainerItemQuestInfo = function(_, slot)
            if slot == 1 then return { questID = 132, isActive = false } end
            if slot == 6 then return { questID = 132, isActive = true, isQuestItem = true } end
            if slot == 7 then return { isQuestItem = true, isActive = false } end
            if slot == 8 then return { questID = 132, isActive = secret } end
            if slot == 9 then return inaccessible end
        end,
    }
`)();

let checks = 0;
function check(condition: boolean, message: string) {
    checks += 1;
    if (!condition) error(message);
}

const result = readBagContainer(0);
if (!result.ok || result.value === undefined) error("Backpack snapshot is readable");
const bag = result.value;
const runtime = createRuntime(() => () => {});
const demo = runtime.scope();
let paints = 0;
const refresh = withReactiveScope(demo, () => useBackpack(() => { paints++; }));
if (!refresh.ok) error(refresh.reason);
const reads = backpackReads();
refresh.value.schedule();
refresh.value.schedule();
runtime.frameJobs.step(true);
check(backpackReads() === reads + 1 && paints === 1, "Two refreshes in one frame read and paint the backpack once");
refresh.value.schedule();
runtime.frameJobs.step(true);
check(backpackReads() === reads + 2 && paints === 1, "An unchanged backpack is checked again without repainting");
refresh.value.schedule();
demo.dispose();
runtime.frameJobs.step(true);
check(backpackReads() === reads + 2, "Disposing the view cancels a pending backpack read");
// A failed paint (for example during protected layout) must be retried on the next request.
let attempts = 0;
let reports = 0;
const retryRuntime = createRuntime(() => () => {}, () => { reports++; });
const retryOwner = retryRuntime.scope();
const retry = withReactiveScope(retryOwner, () => useBackpack(() => {
    attempts++;
    if (attempts === 1) return fail("Layout deferred");
}));
if (!retry.ok) error(retry.reason);
retry.value.schedule();
retry.value.cancel();
retryRuntime.frameJobs.step(true);
check(attempts === 0, "Cancel before the first read");
for (let i = 0; i < 3; i++) {
    retry.value.schedule();
    retryRuntime.frameJobs.step(true);
}
check(reports === 1 && attempts === 2, "Retry unchanged data after failed paint, skip after success");
retryOwner.dispose();
const same = readBagContainerDelta(0, bag);
check(same.ok && same.value === bag, "A stable snapshot shares all item, empty and inaccessible slots");
loadstring(`
    local original = C_Container.GetContainerItemInfo
    function C_Container.GetContainerItemInfo(bag, slot)
        local item = original(bag, slot)
        if slot == 7 then item.isLocked = true end
        return item
    end
`)();
const delta = readBagContainerDelta(0, bag);
if (!delta.ok || !delta.value) error("A changed bag stays readable");
const locked = delta.value.slots[6];
check(delta.value !== bag && delta.value.slots[0] === bag.slots[0] && locked !== bag.slots[6] &&
    locked.kind === "item" && locked.locked === true && delta.value.slots[8] === bag.slots[8], "Only a changed slot is replaced");
const smaller = readBagContainerDelta(-2, bag);
check(smaller.ok && smaller.value?.size === 2 && smaller.value.slots[0] !== bag.slots[0], "Separate bag addresses never share slot identities");
check(bag.size === 9 && bag.free === 1 && bag.family === 0, "Container metadata is readable");
check(bag.slots.length === 9, "Physical slots keep a dense mapping");
const first = bag.slots[0];
check(first.kind === "item" && first.itemId === 6256 && first.locked === false && first.quality === undefined,
    "Readable fields survive and an opaque field stays unavailable");
check(bag.slots[1].kind === "empty", "A vacant slot is empty");
check(bag.slots[2].kind === "unavailable", "A secret item record is not an empty slot");
check(bag.slots[3].kind === "unavailable", "An inaccessible table is not an empty slot");
check(bag.slots[4].kind === "unavailable", "An unreadable item ID cannot be acted on");
check(first.kind === "item" && first.startsQuest === true && first.questItem === true, "A pending quest starter has the border and the badge");
for (const index of [5, 6, 7]) {
    const item = bag.slots[index];
    check(item.kind === "item" && item.questItem === true, "A readable quest flag or ID enables the border");
}
check(readBagItemLocation(0, 1)?.guid === "Item-123-456", "Native bag location and identity");
check(readBagItemLocation(0, 2) === undefined, "Empty position");
check(readBagItemLocation(0, 3) === undefined, "Unavailable identity");
check(readBagItemLocation(0, 4) === undefined, "Location constructor can fail");
const timing = readBagSlotCooldown(0, 1);
check(timing?.start === 42 && timing.duration === 18 && timing.rate === 1, "Read an active physical bag slot cooldown");
check(readBagSlotCooldown(0, 2) === undefined, "Disabled slot cooldowns are omitted");
check(readBagSlotCooldown(0, 3) === undefined, "Restricted timing stays unreadable");
check(readBagSlotCooldown(0, 4) === undefined, "Zero duration has no cooldown");
for (const index of [5, 6, 7, 8]) {
    const item = bag.slots[index];
    check(item.kind === "item" && item.startsQuest === undefined, "Active, ordinary and restricted quest metadata stay unmarked");
}
const closed = readBagContainer(4);
check(closed.ok && closed.value === undefined, "Opaque container capacity does not present an empty bag");
const outside = readBagSlot(0, 10);
check(outside.ok && outside.value.kind === "unavailable", "An invalidated slot cannot be used as an empty destination");
check(!readBagSlot(0, 0).ok, "Malformed slots fail before a game read");
const keys = readBagContainer(-2);
check(keys.ok && keys.value?.slots.length === 2, "Keyring exposes only the client's unlocked slots");
const lockedKey = readBagSlot(-2, 3);
check(lockedKey.ok && lockedKey.value.kind === "unavailable", "A locked keyring slot is unavailable for input");
holdBagItem(true);
check(pickUpMerchantBagSlot(0, 1, 6256).ok && lastBagPickup() === 1,
    "A held item can go to an occupied slot for native merging or swapping");
check(pickUpMerchantBagSlot(0, 2, 6256).ok && lastBagPickup() === 2,
    "An origin slot emptied by pickup accepts the item even with a stale visual snapshot");
check(pickUpMerchantBagSlot(0, 6, 6257).ok && lastBagPickup() === 6,
    "A held item can return to an occupied origin while its lock state is unavailable");
check(!pickUpMerchantBagSlot(0, 1, 6257).ok && !pickUpMerchantBagSlot(0, 3).ok && lastBagPickup() === 6,
    "A changed occupied destination or inaccessible slot never receives an input");
holdBagItem(false);
check(!pickUpMerchantBagSlot(0, 6, 6257).ok && !pickUpMerchantBagSlot(0, 2).ok && lastBagPickup() === 6,
    "With an empty cursor the action still requires a confirmed unlocked item");
print("bag-containers: " + checks + " checks passed");
