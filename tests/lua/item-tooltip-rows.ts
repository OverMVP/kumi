import { createRuntime } from "../../src/runtime";
import { observeBagItemTooltip, observeItemTooltipRows, refreshBagItemTooltip } from "../../wow/bag-tooltip";
import type { Frame } from "../../wow/frames";
import { protect } from "../../wow/protect";

declare function loadstring(this: void, source: string): (this: void) => void;
declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare const ItemRefTooltip: Frame;
declare function measured(this: void): void;
declare function showItem(this: void, target: string): number;

loadstring(`
    local hidden, prepare, calls, installs = {}, nil, 0, 0
    function InCombatLockdown() return true end
    function issecretvalue(value) return rawequal(value, hidden) end
    function frame()
        return {
            IsForbidden = function(self) return self.forbidden or false end,
            IsProtected = function(self) return self.protected or false end,
            AddLine = function(self, text) self.label = text end
        }
    end
    GameTooltip, ItemRefTooltip = frame(), frame()
    function addProcessor()
        Enum = { TooltipDataType = { Item = 0 } }
        TooltipDataProcessor = {
            AddTooltipPostCall = function(kind, callback)
                installs = installs + 1
                assert(kind == 0 and installs == 1)
                prepare = callback
            end
        }
    end
    function measured()
        assert(ItemRefTooltip.label == "Price")
        calls = calls + 1
    end
    function showItem(target)
        ItemRefTooltip.label = nil
        prepare(target == "secret" and hidden or _G[target], {id=17})
        return calls
    end
`)();

const root = createRuntime(() => () => {}, undefined, protect).scope();
const skin = root.fork();
const unavailable = observeItemTooltipRows(skin, ItemRefTooltip, measured);
if (!unavailable.ok || unavailable.value) error("Clients without an item processor keep resize handling");
loadstring("addProcessor()")();
function prepare(this: void) {
    const refresh = refreshBagItemTooltip();
    if (!refresh.ok || refresh.value) error("Do not rebuild inside the item post-call");
    measured();
}
const hooked = observeItemTooltipRows(skin, ItemRefTooltip, prepare);
const prices = observeBagItemTooltip(root, () => ["Price"]);
if (!hooked.ok || !hooked.value || !prices.ok) error("Share the item processor");
if (showItem("GameTooltip") !== 0 || showItem("secret") !== 0) error("Only the requested host");
if (showItem("ItemRefTooltip") !== 1) error("Price must be present on the first pass");
loadstring("ItemRefTooltip.protected=true")();
if (showItem("ItemRefTooltip") !== 1) error("Protected frame in combat");
loadstring("ItemRefTooltip.protected=false; ItemRefTooltip.forbidden=true")();
if (showItem("ItemRefTooltip") !== 1) error("Forbidden tooltip");
loadstring("ItemRefTooltip.forbidden=false")();
const next = root.fork();
const reused = observeItemTooltipRows(next, ItemRefTooltip, prepare);
if (!reused.ok || !reused.value) error("New owner");
skin.dispose();
if (showItem("ItemRefTooltip") !== 2) error("Disposing the old owner must keep the new one");
next.dispose();
if (showItem("ItemRefTooltip") !== 2) error("Release the last observer");
loadstring("assert(ItemRefTooltip.label == 'Price')")();
root.dispose();
if (observeItemTooltipRows(root, ItemRefTooltip, prepare).ok) error("A disposed scope cannot reattach");
print("Item tooltip first measurement, annotation order, ownership and guarded frames passed");
