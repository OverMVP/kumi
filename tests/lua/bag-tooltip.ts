import { createRuntime } from "../../src/runtime";
import { observeBagItemTooltip, refreshBagItemTooltip } from "../../wow/bag-tooltip";

declare function loadstring(this: void, source: string): (this: void) => void;
declare function error(this: void, message: string): never;
declare function showTooltip(this: void, protectedFrame: boolean, hidden: boolean): number;

loadstring(`
    local callback, secret, lines = nil, {}, 0
    function InCombatLockdown() return true end
    function issecretvalue(value) return rawequal(value, secret) end
    Enum = { TooltipDataType = { Item = 0 } }
    TooltipDataProcessor = { AddTooltipPostCall = function(_, fn) callback = fn end }
    C_Container = {
        GetContainerNumSlots = function() return 2 end,
        GetContainerItemInfo = function(bag, slot)
            if bag == 4 then return {itemID=42, stackCount=secret} end
            if bag == 3 then return {itemID=43, stackCount=20} end
            return {itemID=42, stackCount=slot == 1 and 5 or 20}
        end
    }
    GameTooltip = {}
    function GameTooltip:IsForbidden() return false end
    function GameTooltip:IsProtected() return self.protectedFrame end
    function GameTooltip:AddLine(line) if line == "owned" then lines = lines + 1 end end
    function showTooltip(protectedFrame, hidden)
        GameTooltip.protectedFrame = protectedFrame
        callback(GameTooltip, { id = hidden and secret or 42 })
        return lines
    end
`)();

const scope = createRuntime(() => () => {}).scope();
const watch = observeBagItemTooltip(scope, () => ["owned"]);
if (!watch.ok || showTooltip(false, false) !== 1) error("Writable tooltip must show inventory in combat");
if (showTooltip(true, false) !== 1 || showTooltip(false, true) !== 1) error("Skip protected frames and hidden IDs");
loadstring(`function GameTooltip:AddDoubleLine(left, right) assert(left=="Price" and right=="42") self.price=right end`)();
const paired = observeBagItemTooltip(scope, () => [{ left: "Price", right: "42" }]);
if (!paired.ok) error(paired.reason);
watch.value();
showTooltip(false, false);
loadstring("assert(GameTooltip.price=='42')")();
let count: number | undefined;
const stacked = observeBagItemTooltip(scope, (_, n) => { count = n; return []; });
if (!stacked.ok) error(stacked.reason);
function stack(info: string, expected?: number) {
    loadstring("GameTooltip.info = " + info)();
    showTooltip(false, false);
    if (count !== expected) error("Wrong tooltip stack for " + info);
}
stack("{getterName='GetBagItem', getterArgs={0,1}}", 5);
stack("{getterName='GetBagItem', getterArgs={0,2}}", 20);
stack("{getterName='GetHyperlink', getterArgs={0,2}}");
stack("{getterName='GetBagItem', getterArgs={3,1}}");
stack("{getterName='GetBagItem', getterArgs={4,1}}");
stack("nil");
loadstring(`
    local rebuilds = 0
    function GameTooltip:IsShown() return not self.hidden end
    function GameTooltip:GetPrimaryTooltipInfo() return self.info end
    function GameTooltip:RebuildFromTooltipInfo()
        rebuilds = rebuilds + 1
        self.price = nil
        showTooltip(false, false)
    end
    GameTooltip.info = {getterName='GetBagItem',getterArgs={0,2}}
    GameTooltip.processingInfo = GameTooltip.info
`)();
const refreshed = refreshBagItemTooltip();
if (!refreshed.ok || !refreshed.value || count !== 20) error("Rebuild a bag slot with the current provider");
loadstring("assert(GameTooltip.price=='42');GameTooltip.hidden=true")();
function skipRefresh(reason: string) {
    const result = refreshBagItemTooltip();
    if (!result.ok || result.value) error(reason);
}
skipRefresh("Skip hidden");
loadstring("GameTooltip.hidden=false;GameTooltip.protectedFrame=true")();
skipRefresh("Skip protected");
loadstring("GameTooltip.protectedFrame=false;GameTooltip.info={getterName='GetHyperlink'}")();
skipRefresh("Preserve link and comparison tooltips");
loadstring("GameTooltip.info={getterName='GetBagItem'};GameTooltip.RebuildFromTooltipInfo=nil")();
skipRefresh("Legacy client");
scope.dispose();
skipRefresh("No provider");
if (showTooltip(false, false) !== 1) error("Disposed provider must not run");
