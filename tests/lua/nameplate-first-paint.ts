import { createRuntime, ok } from "@kumi/core";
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

loadstring(`
local Frame = {}
Frame.__index = Frame
function createMockFrame(parent, shown)
    return setmetatable({ _parent = parent, _shown = shown, _alpha = 1, _level = 1, _points = 0, _ignoreAlpha = false }, Frame)
end
function Frame:IsForbidden() return false end
function Frame:IsProtected() return false, false end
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
function Frame:IsShown() return self._shown end
function Frame:IsVisible() return self._shown and (self._parent == nil or self._parent:IsVisible()) end
function Frame:Show()
    local visible = self:IsVisible()
    self._shown = true
    if not visible and self:IsVisible() and self._onShow then self._onShow() end
end
function Frame:Hide() self._shown = false end
function Frame:SetShown(shown) if shown then self:Show() else self:Hide() end end
function setOnShow(frame, callback) frame._onShow = callback end

function hooksecurefunc(target, method, hook)
    local original = target[method]
    target[method] = function(...)
        original(...)
        hook(...)
    end
end

local plates, order = {}, {}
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
    GetNamePlates = function() return order end,
    GetNamePlateForUnit = function(unit) return plates[unit] end,
}
UnitNameplateShowsWidgetsOnly = function() return false end
UnitIsGameObject = function() return false end
UnitIsUnit = function() return false end
InCombatLockdown = function() return false end
`)();

let checks = 0;
function check(condition: boolean, message: string) {
    checks++;
    if (!condition) error(message);
}

let advance: ((this: void) => void) | undefined;
const runtime = createRuntime(() => () => {}, undefined, protect, {
    driver: {
        nowMs: () => 0,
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
const setup = withReactiveScope(scope, () => createNameplatesDriver<string, Slot, string>({
    createSlot: index => ({
        index, unit: ref<string | undefined>(undefined), identity: ref<string | undefined>(undefined),
        shown: ref(false), paintRevision: ref(0), release: () => {},
    }),
    readIdentity: unit => ok(unit),
    readVisualData: unit => ok(unit),
    bindVisual: () => {},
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
function prepare(slot: Slot): MockFrame {
    const root = createMockFrame(home, true);
    const surface = createMockFrame(root, false);
    const marked = markRelativeLayout(root as unknown as Frame, scope);
    if (!marked.ok) error(marked.reason);
    setOnShow(surface, () => { driver.presentSurface(slot); });
    driver.bind(slot.index, root as unknown as Frame);
    driver.bindSurface(slot.index, surface as unknown as Frame);
    return surface;
}
const first = pool[0]!;
const second = pool[1]!;
const firstSurface = prepare(first);
const secondSurface = prepare(second);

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

scope.dispose();
print("nameplate first paint: " + String(checks) + " checks passed");
