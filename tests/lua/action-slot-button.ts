import { ref } from "../../src";
import type { FrameStep } from "../../src/frame-scheduler";
import type { Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { bindSecureActionSlot, bindSecureClickTarget } from "../../wow/action-button";
import type { Button } from "../../wow/frames";
import { hookSecureFunction } from "../../wow/native-hooks";

declare function loadstring(this: void, code: string): (this: void) => SlotMock;
declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare const _G: object;

interface SlotMock {
    button: Button;
    attribute(this: void, key: string): unknown;
    clicks(this: void): string;
    fire(this: void, script: string, ...args: unknown[]): void;
    page(this: void, slot: number): void;
    picked(this: void): number;
    placed(this: void): number;
    tooltip(this: void): number | undefined;
    combat(this: void, active: boolean): void;
    locked(this: void, active: boolean): void;
    modified(this: void, active: boolean): void;
    regen(this: void): void;
    press(this: void, id: number): void;
    errors(this: void): number;
    updateTooltip(this: void): boolean;
}

const mock = loadstring(`
local lockdown, cvarLocked, modified, picked, placed = false, false, false, 0, 0
local frames = {}
function InCombatLockdown() return lockdown end
function issecretvalue() return false end
local errors = 0
function geterrorhandler() return function() errors = errors + 1 end end
C_CVar = nil
C_CVar = { GetCVarBool = function(name)
    if name == "UberTooltips" then return false end
    assert(name == "lockActionBars"); return cvarLocked
end }
function IsModifiedClick(action) assert(action == "PICKUPACTION"); return modified end
function PickupAction(slot) picked = slot end
function PlaceAction(slot) placed = slot end
local tooltip = { shown = false }
function tooltip:SetOwner(owner) self.owner = owner end
function tooltip:SetAction(slot) self.action = slot; return slot ~= 99 end
function tooltip:Show() self.shown = true end
function tooltip:Hide() self.shown = false end
GameTooltip = tooltip
function CreateFrame()
    local frame = { scripts = {}, events = {} }
    function frame:SetScript(script, handler) self.scripts[script] = handler end
    function frame:RegisterEvent(event) self.events[event] = true end
    function frame:UnregisterEvent(event) self.events[event] = nil end
    function frame:IsEventRegistered(event) return self.events[event] == true end
    frames[#frames + 1] = frame
    return frame
end
local button = { attrs = {}, scripts = {}, hooks = {} }
function button:HasScript() return true end
function button:IsForbidden() return false end
function button:IsProtected() return true, true end
local function fire(script, ...)
    if button.scripts[script] then button.scripts[script](button, ...) end
    for _, hook in ipairs(button.hooks[script] or {}) do hook(button, ...) end
end
function button:SetAttribute(key, value)
    assert(not lockdown, "attribute written in combat")
    self.attrs[key] = value
    fire("OnAttributeChanged", key, value)
end
function button:GetAttribute(key) return self.attrs[key] end
function button:HookScript(script, hook) self.hooks[script] = self.hooks[script] or {}; table.insert(self.hooks[script], hook) end
function button:SetScript(script, handler) self.scripts[script] = handler end
function button:RegisterForClicks(...) self.clicks = table.concat({ ... }, ",") end
function button:RegisterForDrag(...) self.drag = table.concat({ ... }, ",") end
function ActionButtonDown(id) end
local hooks = {}
function hooksecurefunc(name, hook)
    local original = _G[name]
    _G[name] = function(...) original(...); hook(...) end
end
return {
    button = button,
    attribute = function(key) return button.attrs[key] end,
    clicks = function() return button.clicks end,
    fire = fire,
    page = function(slot) button.attrs.action = slot; fire("OnAttributeChanged", "action", slot) end,
    picked = function() return picked end,
    placed = function() return placed end,
    tooltip = function() return tooltip.shown and tooltip.action or nil end,
    combat = function(active) lockdown = active end,
    locked = function(active) cvarLocked = active end,
    modified = function(active) modified = active end,
    regen = function()
        for _, frame in ipairs(frames) do
            if frame.events.PLAYER_REGEN_ENABLED and frame.scripts.OnEvent then frame.scripts.OnEvent(frame, "PLAYER_REGEN_ENABLED") end
        end
    end,
    press = function(id) ActionButtonDown(id) end,
    errors = function() return errors end,
    updateTooltip = function() return type(button.UpdateTooltip) == "function" end,
}
`)();

let checks = 0;
function check(condition: unknown, message: string) {
    checks++;
    if (!condition) error(message);
}

const failures: string[] = [];
let step: FrameStep | undefined;
const runtime = createRuntime(() => () => {}, failure => failures.push(failure.reason), undefined, {
    driver: { start(run) {
        step = run;
        return () => { if (step === run) step = undefined; };
    } },
});
function drain() {
    for (let index = 0; index < 20 && step !== undefined; index++) {
        const run = step;
        if (run() === undefined && step === run) step = undefined;
    }
}

const scope = runtime.scope();
const empty = runtime.scope();
check(bindSecureActionSlot(mock.button, empty, undefined) === undefined, "An empty slot binds");
check(mock.attribute("type") === undefined && mock.attribute("action") === undefined,
    "An empty slot leaves no action type, so a click cannot fall back to slot 1");
check(empty.dispose().ok, "Dispose the empty binding");

const slot = ref<number | undefined>(13);
const bound = bindSecureActionSlot(mock.button, scope, slot);
check(bound === undefined, bound?.reason ?? "");
check(mock.attribute("type") === "action" && mock.attribute("typerelease") === "actionrelease" && mock.attribute("action") === 13,
    "The first slot is in place at mount, before any paging captures it");
check(mock.attribute("checkselfcast") === true && mock.attribute("checkfocuscast") === true && mock.attribute("checkmouseovercast") === true,
    "The button uses the client's self, focus and mouseover cast checks");
check(mock.attribute("useOnKeyDown") === false && mock.clicks() === "AnyUp",
    "A click acts on release, so pressing to drag never casts");

slot.value = undefined;
drain();
check(mock.attribute("type") === undefined && mock.attribute("action") === undefined, "Clearing the slot clears the action type");
slot.value = 13;
drain();
check(mock.attribute("type") === "action" && mock.attribute("action") === 13, "A slot comes back with its action type");

mock.fire("OnEnter", false);
check(mock.tooltip() === 13 && mock.updateTooltip(), "Hovering shows the slot's tooltip and keeps it current");
mock.page(25);
check(mock.tooltip() === 25, "The tooltip follows a page change made by secure paging");
mock.page(99);
check(mock.tooltip() === undefined, "An empty slot hides the tooltip");
mock.page(25);
mock.fire("OnLeave", false);
check(mock.tooltip() === undefined && !mock.updateTooltip(), "Leaving hides the tooltip and stops its refresh");

mock.fire("OnDragStart", "LeftButton");
check(mock.picked() === 25, "An unlocked bar picks up the current page's action");
mock.locked(true);
mock.fire("OnDragStart", "LeftButton");
mock.fire("OnReceiveDrag");
check(mock.picked() === 25 && mock.placed() === 25, "A locked bar still accepts a dropped action");
mock.modified(true);
mock.page(26);
mock.fire("OnDragStart", "LeftButton");
check(mock.picked() === 26, "The pickup modifier lifts an action from a locked bar");

mock.combat(true);
mock.fire("OnDragStart", "LeftButton");
mock.page(27);
mock.fire("OnReceiveDrag");
check(mock.picked() === 26 && mock.placed() === 25, "Pickup and placement wait for the end of combat");
slot.value = 61;
drain();
check(mock.attribute("action") === 27, "A slot change waits for the end of combat");
mock.combat(false);
mock.regen();
drain();
check(mock.attribute("action") === 61, "The pending slot applies after combat");

(mock.button as unknown as { attrs: Record<string, unknown> }).attrs["_childupdate-actionpage"] = "paging";
slot.value = 73;
drain();
check(mock.attribute("action") === 61 && mock.errors() === 0, "A paged button keeps its paging's slot and queues the change silently");
(mock.button as unknown as { SetAttribute(this: object, key: string, value?: unknown): void }).SetAttribute("_childupdate-actionpage", undefined);
drain();
check(mock.attribute("action") === 73, "A released paging hands the button the slot the binding asked for meanwhile");

let pressed = 0;
const missing = hookSecureFunction("NoSuchHandler", () => {}, scope);
check(!missing.ok, "A missing global function fails without installing a hook");
const hook = hookSecureFunction("ActionButtonDown", id => { if (id === 3) pressed++; }, scope);
check(hook.ok, hook.ok ? "" : hook.reason);
const second = hookSecureFunction("ActionButtonDown", () => { pressed += 10; }, scope);
check(second.ok, "A second listener shares the native hook");
mock.press(3);
check(pressed === 11, "Global function hooks deliver the call's arguments to every listener");
(second as Result<() => void> & { ok: true }).value();
mock.press(3);
check(pressed === 12, "A cancelled listener stops receiving calls");

check(scope.dispose().ok && failures.length === 0, failures[0] ?? "Dispose the action slot button");
mock.press(3);
const picked = mock.picked();
mock.page(30);
mock.fire("OnDragStart", "LeftButton");
check(pressed === 12 && mock.picked() === picked, "A disposed scope stops its hooks and drag handling");
(_G as Record<string, unknown>).PetActionButton1 = {};
const forwarded = mock.button;
check(bindSecureClickTarget(forwarded, "MissingPetButton") !== undefined, "A missing click target fails at mount");
check(bindSecureClickTarget(forwarded, "PetActionButton1") === undefined && mock.attribute("type") === "click"
    && mock.attribute("clickbutton") === (_G as Record<string, unknown>).PetActionButton1 && mock.clicks() === "AnyUp",
    "A click target forwards release clicks to the named button");
print("action-slot-button: " + checks + " checks passed");
