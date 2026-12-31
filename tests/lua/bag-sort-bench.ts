import { requestPhysicalBagSort } from "../../wow/bag-operations";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;

// Model 60 occupied slots in five 16-slot bags. All engine calls are mocks,
// so the timings cover only the work leading up to the native sort.
loadstring(`
    Enum = { BagIndex = { Backpack = 0 } }
    NUM_TOTAL_EQUIPPED_BAG_SLOTS = 4
    function InCombatLockdown() return false end
    function GetCursorInfo() end
    local info, extras, sorts = 0, 0, 0
    C_Container = {
        GetContainerNumSlots = function() return 16 end,
        GetContainerItemInfo = function(bag, slot)
            info = info + 1
            if slot <= 12 then
                return {itemID=1000+bag*16+slot, stackCount=1, isLocked=false, quality=2, itemName="Cloth"}
            end
        end,
        GetContainerItemQuestInfo = function() extras=extras+1; return {isQuestItem=false} end,
        GetContainerNumFreeSlots = function() extras=extras+1; return 4,0 end,
        GetBagName = function() extras=extras+1; return "Bag" end,
        SortBags = function() sorts=sorts+1 end,
    }
    C_NewItems = { IsNewItem = function() extras=extras+1; return false end }
    function measure(label)
        if label == "start" then
            info, extras, sorts = 0, 0, 0
            collectgarbage("collect")
            collectgarbage("stop")
            startMemory, startTime = collectgarbage("count"), os.clock()
        else
            local elapsed, memory = os.clock()-startTime, collectgarbage("count")-startMemory
            collectgarbage("restart")
            assert(sorts==500 and info==sorts*80)
            assert(extras==0, "A sort should not read bag names, free space, quest or new-item flags")
            print(string.format("sort request: %.3f ms, %.2f KiB allocated, %d slot reads, %d extra reads per run",
                elapsed*1000/sorts, memory/sorts, info/sorts, extras/sorts))
        end
    end
`)();

for (let run = 0; run < 10; run++) requestPhysicalBagSort("bags");
loadstring('measure("start")')();
for (let run = 0; run < 500; run++) {
    if (!requestPhysicalBagSort("bags").ok) error("Bag sort rejected a valid inventory");
}
loadstring('measure("end")')();
