import { withReactiveScope } from "../../src/reactive-scope";
import { createRuntime } from "../../src/runtime";
import type { Result } from "../../src/result";
import type { Frame } from "../../wow/frames";
import { useHotkeys } from "../../wow/hotkeys";

declare function loadstring(this: void, source: string): (this: void) => void;
declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function newPanel(this: void, strata: string): Frame;
declare function wheel(this: void, frame: Frame, delta: number): void;
declare function sendKey(this: void, key: string, down: boolean): void;
declare function tickKeyState(this: void): void;
declare function setModifiers(this: void, ctrl: boolean, meta: boolean): void;
declare function setTextFocus(this: void, active: boolean): void;
declare function setCombat(this: void, active: boolean): void;
declare function listenerShown(this: void): boolean;
declare function listenerPropagates(this: void): boolean;
declare function triggerBinding(this: void, id: string): void;
declare function hasBindingDispatcher(this: void): boolean;

loadstring(`
    UIParent = {}
    local combat, ctrl, meta, focus, listener = true, false, false
    local events = {}
    local keys = {}
    function InCombatLockdown() return combat end
    function GetCurrentKeyBoardFocus() return focus end
    function IsAltKeyDown() return false end
    function IsShiftKeyDown() return false end
    function IsControlKeyDown() return ctrl end
    function IsMetaKeyDown() return meta end
    function IsKeyDown(key) return keys[key] == true end
    function setModifiers(control, command) ctrl, meta = control, command end
    function setTextFocus(active) focus = active and {} or nil end
    function geterrorhandler() return error end

    local function frame(strata)
        local f = { scripts = {}, shown = true, events = {} }
        function f:SetScript(name, callback) self.scripts[name] = callback end
        function f:HookScript(name, callback) self.scripts[name] = callback end
        function f:HasScript() return true end
        function f:IsForbidden() return false end
        function f:IsProtected() return false, false end
        function f:GetFrameStrata() return strata end
        function f:GetFrameLevel() return 1 end
        function f:IsVisible() return self.shown end
        function f:IsShown() return self.shown end
        function f:SetShown(shown)
            if self.shown == shown then return end
            self.shown = shown
            local handler = self.scripts[shown and "OnShow" or "OnHide"]
            if handler then handler(self) end
        end
        function f:Show() self:SetShown(true) end
        function f:Hide() self:SetShown(false) end
        function f:EnableMouse() end
        function f:EnableMouseWheel(enabled) self.wheel = enabled end
        function f:IsMouseWheelEnabled() return self.wheel or false end
        function f:EnableKeyboard(enabled)
            assert(not combat and not self.shown)
            self.keyboard = enabled
        end
        function f:SetPropagateKeyboardInput(propagates)
            assert(not combat and self.keyboard)
            self.propagates = propagates
        end
        function f:GetPropagateKeyboardInput() return self.propagates end
        function f:RegisterEvent(event) self.events[event] = true; events[self] = true end
        function f:UnregisterEvent(event) self.events[event] = nil end
        return f
    end
    function newPanel(strata) return frame(strata) end
    function CreateFrame(_, _, parent)
        local current = frame("LOW")
        if parent == UIParent then listener = current end
        return current
    end
    function setCombat(active)
        combat = active
        local event = active and "PLAYER_REGEN_DISABLED" or "PLAYER_REGEN_ENABLED"
        for frame in pairs(events) do
            if frame.events[event] and frame.scripts.OnEvent then frame.scripts.OnEvent(frame, event) end
        end
    end
    function sendKey(key, down)
        keys[key] = down or nil
        if not listener or not listener.shown or focus then return end
        local script = listener.scripts[down and "OnKeyDown" or "OnKeyUp"]
        if script then script(listener, key) end
    end
    function wheel(frame, delta)
        if frame.shown and frame.wheel and frame.scripts.OnMouseWheel then frame.scripts.OnMouseWheel(frame, delta) end
    end
    function tickKeyState()
        if listener and listener.scripts.OnUpdate then listener.scripts.OnUpdate(listener, .016) end
    end
    function listenerShown() return listener ~= nil and listener.shown end
    function listenerPropagates() return listener:GetPropagateKeyboardInput() end
    function triggerBinding(id) if TestAddon_OnBinding then TestAddon_OnBinding(id) end end
    function hasBindingDispatcher() return TestAddon_OnBinding ~= nil end
`)();

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

const runtime = createRuntime(() => () => undefined);
const first = runtime.scope();
const second = runtime.scope();
const global = runtime.scope();
const low = newPanel("MEDIUM");
const top = newPanel("DIALOG");
let localCount = 0;
let dialogCount = 0;
let globalCount = 0;
let allowGlobal = true;
const bindFirst = value(withReactiveScope(first, () => useHotkeys({ "CTRL-F": () => { localCount++; } }, { scope: "frame" })));
const bindSecond = value(withReactiveScope(second, () => useHotkeys({ "CTRL-F": () => { dialogCount++; } }, { scope: "frame" })));
value(withReactiveScope(global, () => useHotkeys({ OPEN_SETTINGS: () => { globalCount++; } },
    { scope: "global", dispatcher: "TestAddon_OnBinding", enabled: () => allowGlobal })));
bindFirst(low);
bindSecond(top);
check(!listenerShown(), "keyboard setup must wait for combat to end");
setCombat(false);
runtime.frameJobs.step(true);
check(listenerShown(), "a visible registered frame activates the passive listener");
setModifiers(true, false);
sendKey("F", true);
top.Hide();
sendKey("F", true);
check(dialogCount === 1 && localCount === 0, "the highest frame wins and hiding it cannot repeat a held key");
sendKey("F", false);
sendKey("F", true);
check(localCount === 1, "the newly exposed frame accepts a fresh press");
setTextFocus(true);
sendKey("F", false);
tickKeyState();
setTextFocus(false);
setModifiers(true, true);
sendKey("F", true);
check(localCount === 1, "extra Meta does not match Ctrl-only chords");
setModifiers(true, false);
sendKey("F", true);
check(localCount === 2, "keyboard focus cannot strand the held-key state");
sendKey("F", false);
const arrows = runtime.scope();
let nudgeCount = 0;
let allowNudge = true;
const bindArrows = value(withReactiveScope(arrows, () =>
    useHotkeys({ LEFT: () => { nudgeCount++; } }, { scope: "frame", consume: true, enabled: () => allowNudge })));
top.Show();
bindArrows(top);
setModifiers(false, false);
sendKey("LEFT", true);
check(nudgeCount === 1 && !listenerPropagates(), "an enabled reserved chord must stop the native key-down");
sendKey("W", true);
check(listenerPropagates(), "an unrelated game binding must pass through");
sendKey("LEFT", true);
check(nudgeCount === 1 && !listenerPropagates(), "held-key repeats must stay consumed without moving twice");
sendKey("LEFT", false);
check(!listenerPropagates(), "the handled key-up must stay consumed");
allowNudge = false;
sendKey("LEFT", true);
check(nudgeCount === 1 && listenerPropagates(), "a disabled shortcut must pass through");
allowNudge = true;
sendKey("LEFT", true);
check(nudgeCount === 1 && listenerPropagates(), "enabling a frame during a native press must also pass through repeats");
sendKey("LEFT", false);
check(listenerPropagates(), "a native press must receive its release");
sendKey("LEFT", true);
low.Hide();
top.Hide();
check(listenerShown(), "the listener should remain until the last consumed key is released");
sendKey("LEFT", false);
check(!listenerPropagates() && !listenerShown(), "the hidden frame's consumed release must be handled");
sendKey("LEFT", true);
top.Show();
sendKey("LEFT", true);
check(nudgeCount === 2 && listenerPropagates(), "opening a frame while movement is held cannot swallow the native release");
sendKey("LEFT", false);
sendKey("LEFT", true);
setCombat(true);
check(!listenerShown(), "the listener must release keyboard input in combat");
sendKey("F", true);
check(localCount === 2, "frame callbacks are suspended in combat");
triggerBinding("OPEN_SETTINGS");
triggerBinding("UNDECLARED");
allowGlobal = false;
triggerBinding("OPEN_SETTINGS");
check(globalCount === 1, "only a declared, enabled command is dispatched");
value(first.dispose());
value(second.dispose());
value(arrows.dispose());
value(global.dispose());
check(!listenerShown() && !hasBindingDispatcher(), "disposing scopes hides the listener and removes the dispatcher");
setCombat(false);
setModifiers(false, false);
const panel = newPanel("HIGH");
const scroll = runtime.scope();
let steps = 0;
const bindWheel = value(withReactiveScope(scroll, () => useHotkeys({
    MOUSEWHEELDOWN: () => { steps++; },
    "CTRL-MOUSEWHEELUP": () => { steps += 10; },
}, { scope: "frame" })));
bindWheel(panel);
check(!listenerShown() && panel.IsMouseWheelEnabled(), "wheel input stays on the hovered panel");
wheel(panel, -1);
wheel(panel, -2);
wheel(panel, 1);
check(steps === 2, "one callback per native wheel event, without a key release");
setModifiers(true, false);
wheel(panel, 1);
wheel(panel, -1);
setTextFocus(true);
wheel(panel, 1);
setTextFocus(false);
setCombat(true);
wheel(panel, 1);
check(steps === 12, "exact modifiers, text focus and combat guards apply to the wheel");
setCombat(false);
top.Show();
bindWheel(top);
wheel(panel, 1);
wheel(top, 1);
check(!panel.IsMouseWheelEnabled() && steps === 22, "moving the ref detaches the previous wheel target");
bindWheel(panel);
wheel(panel, 1);
value(scroll.dispose());
wheel(panel, 1);
check(!panel.IsMouseWheelEnabled() && steps === 32, "rebinding never doubles a step and disposal releases the wheel");
print("hotkeys: passed");
