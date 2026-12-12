import type { Frame } from "../../wow/frames";
import type { StockPlate } from "../../wow/nameplate-host";
import { parkPlateChildren, reclaimPlateChildren, restoreNameplateWork, suspendNameplateWork, type NameplateStockWork } from "../../wow/nameplate-stock-work";
import { reveal } from "../../wow/native";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function mockStockNameplate(this: void, protectedLayers?: boolean): StockPlate;
declare function stockWantsAuras(this: void, shown: boolean): void;

loadstring(`
local function frame(protected)
    local shown, parent = true, nil
    return {
        GetParent = function() return parent end,
        SetParent = function(_, nextParent) parent = nextParent end,
        IsForbidden = function() return false end,
        IsProtected = function() return protected == true, protected == true end,
        IsShown = function() return shown end,
        SetShown = function(_, value) shown = value end,
        Hide = function() shown = false end,
    }
end
CreateFrame = function() return frame() end
local desiredAuras = true
InCombatLockdown = function() return false end
function stockWantsAuras(value) desiredAuras = value end
function mockStockNameplate(protectedLayers)
    local auras, cast = frame(protectedLayers), frame(protectedLayers)
    auras.BuffListFrame = frame()
    auras.ShouldBeShown = function() return desiredAuras end
    cast.castBar = frame()
    local stock = { AurasFrame = auras, CastBarsContainer = cast, HealthBarsContainer = frame(), WidgetContainer = frame(), SoftTargetFrame = frame(), LevelFrame = frame(true) }
    for _, child in pairs(stock) do child:SetParent(stock) end
    stock.GetChildren = function() return auras, cast, stock.HealthBarsContainer, stock.WidgetContainer, stock.SoftTargetFrame, stock.LevelFrame end
    return stock
end
`)();

function expect(condition: boolean, message: string) {
    if (!condition) error(message);
}

function shown(frame: Frame): boolean {
    return reveal(frame.IsShown()) === true;
}

const stock = mockStockNameplate();
const auras = stock.AurasFrame!;
const cast = stock.CastBarsContainer!;
const auraWork: NameplateStockWork = {};
const castWork: NameplateStockWork = {};
const parked = {};
expect(parkPlateChildren(stock, parked).ok, "Could not park stock children");
expect(reveal(stock.HealthBarsContainer!.GetParent()) !== stock, "Health container stayed on the visible plate");
expect(reveal(stock.WidgetContainer!.GetParent()) === stock && reveal(stock.SoftTargetFrame!.GetParent()) === stock
    && reveal(stock.LevelFrame!.GetParent()) === stock && reveal(cast.GetParent()) === stock && reveal(auras.GetParent()) === stock,
    "Moved a protected child, widget, or independently managed layer");
expect(reclaimPlateChildren(stock, parked).ok && reveal(stock.HealthBarsContainer!.GetParent()) === stock, "Could not reclaim health");

suspendNameplateWork(stock, "auras", auraWork);
suspendNameplateWork(stock, "cast", castWork);
expect(!shown(auras) && shown(auras.BuffListFrame!), "A hidden stock aura ancestor changed the native list flag");
expect(!shown(cast) && shown(cast.castBar!), "A hidden cast ancestor changed the native cast flag");
expect(restoreNameplateWork(stock, "auras", auraWork, true).ok && shown(auras), "Current owner lost its stock aura fallback");

suspendNameplateWork(stock, "auras", auraWork);
stockWantsAuras(false);
expect(restoreNameplateWork(stock, "auras", auraWork, true).ok && !shown(auras), "Restoration ignored current stock aura visibility");

auras.SetShown(true);
suspendNameplateWork(stock, "auras", auraWork);
expect(restoreNameplateWork(stock, "auras", auraWork, false).ok && !shown(auras), "The old aura hold changed the new owner's visibility");
expect(restoreNameplateWork(stock, "cast", castWork, false).ok && shown(cast), "The persistent cast ancestor stayed hidden after reuse");
const protectedStock = mockStockNameplate(true);
suspendNameplateWork(protectedStock, "auras", auraWork);
suspendNameplateWork(protectedStock, "cast", castWork);
expect(shown(protectedStock.AurasFrame!) && shown(protectedStock.CastBarsContainer!), "A layer that cannot be restored in combat was hidden");
print("nameplate stock work: child state and current owner's fallback preserved");
