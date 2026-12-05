import { readBagContainer, readBagSlot, readBagSlotCooldown } from "../../wow/bag-containers";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;

loadstring(`
    local secret, inaccessible = {}, {}
    function issecretvalue(value) return value == secret end
    function canaccesstable(value) return value ~= inaccessible end
    Enum = { BagIndex = { Keyring = -2 } }
    function GetKeyRingSize() return 2 end
    C_Container = {
        GetContainerNumSlots = function(bag)
            if bag == 4 then return secret end
            return 9
        end,
        GetContainerNumFreeSlots = function() return 1, 0 end,
        GetBagName = function() return "Backpack" end,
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
print("bag-containers: " + checks + " checks passed");
