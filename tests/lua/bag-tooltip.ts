import { createRuntime } from "../../src/runtime";
import { observeBagItemTooltip } from "../../wow/bag-tooltip";

declare function loadstring(this: void, source: string): (this: void) => void;
declare function error(this: void, message: string): never;
declare function showTooltip(this: void, protectedFrame: boolean, hidden: boolean): number;

loadstring(`
    local callback, secret, lines = nil, {}, 0
    function InCombatLockdown() return true end
    function issecretvalue(value) return rawequal(value, secret) end
    Enum = { TooltipDataType = { Item = 0 } }
    TooltipDataProcessor = { AddTooltipPostCall = function(_, fn) callback = fn end }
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
scope.dispose();
if (showTooltip(false, false) !== 1) error("Disposed provider must not run");
