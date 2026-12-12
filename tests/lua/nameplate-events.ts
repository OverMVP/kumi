import { ownedArray } from "../../src/owned-collections";
import { holdPlateEvents, releasePlateEvents, type PlateEventHold } from "../../wow/nameplate-events";
import type { StockPlate } from "../../wow/nameplate-host";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function mockEventPlate(this: void): StockPlate;
declare function hasPlateEvent(this: void, frame: StockPlate, event: string, unit?: string): boolean;

loadstring(`
InCombatLockdown = function() return false end
issecretvalue = function() return false end
function mockEventPlate()
    return {
        events = { PLAYER_TARGET_CHANGED = true, UPDATE_MOUSEOVER_UNIT = true, UNIT_AURA = "nameplate1" },
        IsForbidden = function() return false end,
        IsProtected = function() return false end,
        IsEventRegistered = function(self, event)
            local unit = self.events[event]
            if unit == true then return true end
            if unit then return true, unit end
            return false
        end,
        UnregisterAllEvents = function(self) self.events = {} end,
        UnregisterEvent = function(self, event) self.events[event] = nil end,
        RegisterEvent = function(self, event) self.events[event] = true end,
        RegisterUnitEvent = function(self, event, unit) self.events[event] = unit end,
    }
end
function hasPlateEvent(frame, event, unit) return frame.events[event] == (unit or true) end
function bindCast(frame, unit) frame.unit = unit end
`)();

const frame = mockEventPlate();
const hold: PlateEventHold = {};
const catalog = ownedArray<string>();
catalog.push("PLAYER_TARGET_CHANGED", "UPDATE_MOUSEOVER_UNIT", "UNIT_AURA", "UNIT_HEALTH");
if (!holdPlateEvents(hold, frame, catalog, true, true).ok || hasPlateEvent(frame, "UPDATE_MOUSEOVER_UNIT")
    || !hasPlateEvent(frame, "PLAYER_TARGET_CHANGED") || !hasPlateEvent(frame, "UNIT_AURA", "nameplate1")) error("Partial replacement");
if (!holdPlateEvents(hold, frame, catalog, true).ok || hasPlateEvent(frame, "UNIT_AURA", "nameplate1")) error("Full replacement");
if (!releasePlateEvents(hold, true).ok || !hasPlateEvent(frame, "UNIT_AURA", "nameplate1")
    || !hasPlateEvent(frame, "UPDATE_MOUSEOVER_UNIT")) error("Restore same owner");
if (!holdPlateEvents(hold, frame, catalog, false).ok || hasPlateEvent(frame, "PLAYER_TARGET_CHANGED")) error("Cast driver");
frame.RegisterUnitEvent("UNIT_AURA", "nameplate2");
if (!releasePlateEvents(hold, false).ok || !hasPlateEvent(frame, "UNIT_AURA", "nameplate2")
    || !hasPlateEvent(frame, "UPDATE_MOUSEOVER_UNIT")) error("Restore pooled globals without overwriting the new owner");

declare function bindCast(this: void, frame: StockPlate, unit?: string): void;
const cast = mockEventPlate();
const world = "PLAYER_ENTERING_WORLD";
catalog.push(world);
bindCast(cast, "nameplate1");
cast.RegisterEvent(world);
if (!holdPlateEvents(hold, cast, catalog, false).ok || !releasePlateEvents(hold, true, "nameplate1").ok
    || !hasPlateEvent(cast, world)) error("Restore live cast bar");
if (!holdPlateEvents(hold, cast, catalog, false).ok) error("Hold cast bar");
bindCast(cast);
if (!releasePlateEvents(hold, true, "nameplate1").ok || hasPlateEvent(cast, world)
    || hasPlateEvent(cast, "UNIT_AURA", "nameplate1")) error("Detached cast bar with live parent");
bindCast(cast, "nameplate1");
cast.RegisterEvent(world);
if (!holdPlateEvents(hold, cast, catalog, false).ok) error("Hold pooled bar");
bindCast(cast);
if (!releasePlateEvents(hold, false, "nameplate1").ok || hasPlateEvent(cast, world)) error("Pooled cast bar");
