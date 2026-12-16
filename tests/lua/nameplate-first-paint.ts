import { createRuntime } from "../../src/runtime";
import { ok } from "@kumi/core";
import { ref } from "@kumi/state";
import { ownedMap } from "../../src/owned-collections";
import { withReactiveScope } from "../../src/reactive-scope";
import { installAppUi } from "../../wow/app-ui";
import { createEvents } from "../../wow/events";
import type { Frame } from "../../wow/frames";
import { markRelativeLayout } from "../../wow/layout-view";
import { createNameplatesDriver, type NameplatesDriverSlot } from "../../wow/nameplates-driver";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;

interface MockFrame {
    GetAlpha(): number;
    Show(): void;
}
declare function createMockFrame(this: void, parent: MockFrame | undefined, shown: boolean): MockFrame;
declare function addNameplate(this: void, unit: string, visible: boolean): MockFrame & { readonly UnitFrame: MockFrame };
declare function setOnShow(this: void, frame: MockFrame, callback: (this: void) => void): void;
declare function blockPool(this: void, frame: MockFrame, blocked: boolean): void;
declare function restrictShown(this: void, frame: MockFrame): void;
declare function setMockTarget(this: void, unit: string): void;
declare function restrictGameObject(this: void, unit: string): void;
declare function enumerationCount(this: void): number;

loadstring(`
local Frame = {}
Frame.__index = Frame
function createMockFrame(parent, shown)
    return setmetatable({ _parent = parent, _shown = shown, _alpha = 1, _level = 1, _points = 0, _ignoreAlpha = false }, Frame)
end
function Frame:IsForbidden() return false end
function blockPool(frame, blocked) frame.blocked = blocked end
function Frame:IsProtected() return self.blocked == true, false end
function Frame:GetParent() return self._parent end
function Frame:SetParent(parent) self._parent = parent end
function Frame:GetChildren() end
function Frame:GetFrameStrata() return "MEDIUM" end
function Frame:SetFrameStrata() end
function Frame:GetFrameLevel() return self._level end
function Frame:SetFrameLevel(level) self._level = level end
function Frame:ClearAllPoints() self._points = 0 end
function Frame:SetPoint() self._points = 1 end
function Frame:GetNumPoints() return self._points end
function Frame:IsAnchoringRestricted() return false end
function Frame:GetAlpha() return self._alpha end
function Frame:SetAlpha(alpha) self._alpha = alpha end
function Frame:IsIgnoringParentAlpha() return self._ignoreAlpha end
function Frame:SetIgnoreParentAlpha(ignore) self._ignoreAlpha = ignore end
function Frame:IsShown()
    if self._restrictedShown then error("IsShown is restricted") end
    return self._shown
end
function Frame:IsVisible() return self._shown and (self._parent == nil or self._parent:IsVisible()) end
function Frame:Show()
    local visible = self:IsVisible()
    self._shown = true
    if not visible and self:IsVisible() and self._onShow then self._onShow() end
end
function Frame:Hide() self._shown = false end
function Frame:SetShown(shown) if shown then self:Show() else self:Hide() end end
function setOnShow(frame, callback) frame._onShow = callback end
function restrictShown(frame) frame._restrictedShown = true end

function hooksecurefunc(target, method, hook)
    local original = target[method]
    target[method] = function(...)
        original(...)
        hook(...)
    end
end

local plates, order = {}, {}
local target, restrictedGameObject
local lists = 0
function setMockTarget(unit) target = unit end
function restrictGameObject(unit) restrictedGameObject = unit end
function enumerationCount() return lists end
function addNameplate(unit, visible)
    local base = createMockFrame(nil, visible)
    local stock = createMockFrame(base, true)
    stock.unit = unit
    stock.HealthBarsContainer = createMockFrame(stock, true)
    stock.HealthBarsContainer.healthBar = createMockFrame(stock.HealthBarsContainer, true)
    stock.name = createMockFrame(stock, true)
    base.UnitFrame = stock
    base.GetUnit = function() return unit end
    plates[unit] = base
    order[#order + 1] = base
    return base
end
C_NamePlate = {
    GetNamePlates = function() lists = lists + 1; return order end,
    GetNamePlateForUnit = function(unit) return plates[unit == "target" and target or unit] end,
}
UnitNameplateShowsWidgetsOnly = function() return false end
UnitIsGameObject = function(unit) if unit ~= restrictedGameObject then return false end end
UnitIsUnit = function(unit, alias) return alias == "target" and unit == target end
InCombatLockdown = function() return false end
`)();

let checks = 0;
function check(condition: boolean, message: string) {
    checks++;
    if (!condition) error(message);
}

let advance: ((this: void) => void) | undefined;
let now = 0;
const runtime = createRuntime(() => () => {}, undefined, protect, {
    driver: {
        nowMs: () => now,
        start: step => {
            advance = () => { step(); };
            return () => { advance = undefined; };
        },
    },
});
const scope = runtime.scope();
const listeners = ownedMap<string, (this: void, event: string, unit: string) => void>();
installAppUi(runtime, scope, createEvents((_owner, event, handler) => {
    listeners.set(event, handler as unknown as (this: void, event: string, unit: string) => void);
    return () => { listeners.delete(event); };
}), {} as Parameters<typeof installAppUi>[3]);

type Slot = NameplatesDriverSlot<string>;
let retired = 0;
const targeted = ownedMap<number, boolean>();
const setup = withReactiveScope(scope, () => createNameplatesDriver<string, Slot, string>({
    createSlot: (index, lifetime) => {
        lifetime?.onDispose(() => { retired++; });
        return {
        index, unit: ref<string | undefined>(undefined), identity: ref<string | undefined>(undefined),
        shown: ref(false), paintRevision: ref(0), release: () => {},
        };
    },
    readIdentity: unit => ok(unit),
    readVisualData: unit => ok(unit),
    bindVisual: () => {},
    onTargetChanged: (slot, selected) => { targeted.set(slot.index, selected); },
}, { poolSize: 2 }));
if (!setup.ok) error(setup.reason);
const driver = setup.value;

function emit(event: string, unit: string) {
    const handler = listeners.get(event);
    if (handler === undefined) error("Driver did not observe " + event);
    handler(event, unit);
}

function step(frames: number) {
    for (let frame = 0; frame < frames && advance !== undefined; frame++) advance();
}

driver.activate();
step(8);
const pool = driver.slots.value;
check(pool.length === 2, "The driver did not warm its visual pool");

// The view applies slot.shown to the surface later, from its own frame jobs.
const home = createMockFrame(undefined, true);
function bindSurface(slot: Slot, root: MockFrame): MockFrame {
    const surface = createMockFrame(root, false);
    setOnShow(surface, () => { driver.presentSurface(slot); });
    driver.bindSurface(slot.index, surface as unknown as Frame);
    return surface;
}
function prepare(slot: Slot): MockFrame {
    const root = createMockFrame(home, true);
    const marked = markRelativeLayout(root as unknown as Frame, scope);
    if (!marked.ok) error(marked.reason);
    driver.bind(slot.index, root as unknown as Frame);
    return root;
}
const first = pool[0]!;
const second = pool[1]!;
const firstSurface = bindSurface(first, prepare(first));
const secondRoot = prepare(second);
const secondSurface = bindSurface(second, secondRoot);

// A burst in combat: the view shows the attached surface several frames after the driver claims the plate.
const lagging = addNameplate("nameplate1", true);
emit("NAME_PLATE_UNIT_ADDED", "nameplate1");
step(10);
check(first.unit.value === "nameplate1", "View lag released a healthy slot: " + driver.inspectTarget());
check(first.shown.value, "The waiting slot lost its visibility request");
check(lagging.UnitFrame.GetAlpha() === 1, "The stock plate was hidden before the replacement appeared");
check(!driver.inspectTarget().includes("did not show"), "View lag was reported as a failed paint: " + driver.inspectTarget());

firstSurface.Show();
step(4);
check(lagging.UnitFrame.GetAlpha() === 0, "The stock plate stayed visible after the replacement appeared");
check(driver.inspectTarget().includes("painted 1"), "The late surface was not painted: " + driver.inspectTarget());

// Once the view has shown the surface, a hidden carrier still fails the paint check and returns the slot.
const hidden = addNameplate("nameplate2", false);
emit("NAME_PLATE_UNIT_ADDED", "nameplate2");
step(4);
check(second.unit.value === "nameplate2", "The second plate was not claimed: " + driver.inspectTarget());
secondSurface.Show();
step(12);
check(second.unit.value === undefined, "A shown surface on a hidden carrier kept its slot: " + driver.inspectTarget());
check(hidden.UnitFrame.GetAlpha() === 1, "The stock plate on a hidden carrier was hidden");
check(driver.inspectTarget().includes("nameplate2 Kumi nameplate surface did not show"),
    "The hidden carrier was not reported: " + driver.inspectTarget());
check(first.unit.value === "nameplate1" && lagging.UnitFrame.GetAlpha() === 0, "The painted plate changed: " + driver.inspectTarget());

// Without a bound surface the driver cannot wait for the view and keeps the original paint deadline.
driver.bindSurface(second.index, undefined);
addNameplate("nameplate3", true);
emit("NAME_PLATE_UNIT_ADDED", "nameplate3");
step(12);
check(second.unit.value === undefined, "A slot without a surface waited for the view: " + driver.inspectTarget());
check(driver.inspectTarget().includes("nameplate3 Kumi nameplate surface did not show"),
    "The missing surface was not reported: " + driver.inspectTarget());

// An unreadable shown state counts as shown.
restrictShown(bindSurface(second, secondRoot));
addNameplate("nameplate4", true);
emit("NAME_PLATE_UNIT_ADDED", "nameplate4");
step(12);
check(second.unit.value === undefined, "An unreadable surface waited for the view: " + driver.inspectTarget());
check(driver.inspectTarget().includes("nameplate4 Kumi nameplate surface did not show"),
    "The unreadable surface was not reported: " + driver.inspectTarget());

// A view that never shows the surface releases the slot after the wait limit.
bindSurface(second, secondRoot);
addNameplate("nameplate5", true);
emit("NAME_PLATE_UNIT_ADDED", "nameplate5");
step(4);
check(second.unit.value === "nameplate5", "The plate did not wait for the view: " + driver.inspectTarget());
check(driver.inspectTarget().includes("awaiting view 1"), "The wait was not reported: " + driver.inspectTarget());
const beforeUnitChanges = enumerationCount();
setMockTarget("nameplate1");
emit("PLAYER_TARGET_CHANGED", "target");
check(targeted.get(first.index) === true, "The first active target was not selected");
restrictGameObject("nameplate5");
setMockTarget("nameplate5");
emit("PLAYER_TARGET_CHANGED", "target");
check(targeted.get(first.index) === false && targeted.get(second.index) === true, "Restricted host metadata blocked selecting the active target");
emit("UNIT_FLAGS", "nameplate5");
step(2);
check(enumerationCount() === beforeUnitChanges, "Target or identity changes enumerated the pack");
now = 4999;
step(2);
check(second.unit.value === "nameplate5", "The plate stopped waiting before the limit: " + driver.inspectTarget());
now = 5000;
step(2);
check(driver.inspectTarget().includes("Last fallback nameplate5: Kumi view did not show the surface"),
    "The view timeout was not reported: " + driver.inspectTarget());

const late = bindSurface(second, secondRoot);
addNameplate("nameplate6", false);
emit("NAME_PLATE_UNIT_ADDED", "nameplate6");
step(4);
check(second.unit.value === "nameplate6", "Could not reuse the slot after timeout");
blockPool(home, true);
late.Show();
step(12);
check(driver.inspectTarget().includes("blocked 1,"), "The inaccessible pool did not quarantine the returned visual");
addNameplate("nameplate7", true);
emit("NAME_PLATE_UNIT_ADDED", "nameplate7");
step(4);
check(second.unit.value === undefined, "A waiting plate reused an unparked frame");
blockPool(home, false);
emit("PLAYER_REGEN_ENABLED", "player");
check(driver.inspectTarget().includes("blocked 0,"), "The parked visual was not recovered after combat");
step(6);
check(second.unit.value === "nameplate7", "A waiting plate did not receive the recovered frame: " + driver.inspectTarget());
check(driver.deactivate().ok, "Could not deactivate the visual pool");
check(retired === 2 && driver.slots.value.length === 0, "Controller callbacks outlived their pool");
driver.activate();
step(8);
const replacement = driver.slots.value[0]!;
check(replacement !== undefined && replacement !== first, "A new lifetime did not warm a fresh slot");
const root = prepare(replacement);
bindSurface(replacement, root);
driver.bind(first.index, undefined, first);
driver.bindSurface(first.index, undefined, first);
check(driver.inspectTarget().includes("slots 1, blocked"), "A stale ref removed the new visual");
scope.dispose();
check(retired === 4, "Controller cleanup did not run exactly once per slot");
print("nameplate first paint: " + String(checks) + " checks passed");
