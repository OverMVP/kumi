import { ref } from "../../src";
import type { FrameStep } from "../../src/frame-scheduler";
import { withReactiveScope } from "../../src/reactive-scope";
import { createRuntime } from "../../src/runtime";
import type { Frame } from "../../wow/frames";
import { useKeyCapture } from "../../wow/key-capture";

declare function loadstring(this: void, source: string): (this: void) => CaptureMock;
declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

interface CaptureMock {
    layer: Frame;
    show(this: void, shown: boolean): void;
    key(this: void, key: string): void;
    mouse(this: void, button: string): void;
    wheel(this: void, delta: number): void;
    modifiers(this: void, alt: boolean, ctrl: boolean, shift: boolean): void;
    combat(this: void, active: boolean): void;
    keyboard(this: void): boolean;
    propagates(this: void): boolean;
}

const mock = loadstring(`
local combat, alt, ctrl, shift = false, false, false, false
local eventFrames = {}
local keyboard
function InCombatLockdown() return combat end
function issecretvalue() return false end
function geterrorhandler() return error end
function IsAltKeyDown() return alt end
function IsControlKeyDown() return ctrl end
function IsShiftKeyDown() return shift end
function IsMetaKeyDown() return false end
function CreateFrame()
    local frame = { events = {}, scripts = {}, shown = true, propagate = true }
    function frame:SetScript(name, callback) self.scripts[name] = callback end
    function frame:RegisterEvent(event) self.events[event] = true; return true end
    function frame:UnregisterEvent(event) self.events[event] = nil end
    function frame:IsEventRegistered(event) return self.events[event] == true end
    function frame:Hide() self.shown = false end
    function frame:Show() self.shown = true end
    function frame:IsShown() return self.shown end
    function frame:EnableMouse() end
    function frame:EnableKeyboard(enabled)
        assert(not combat, "keyboard changed in combat")
        if enabled then keyboard = self elseif keyboard == self then keyboard = nil end
    end
    function frame:SetPropagateKeyboardInput(propagate)
        assert(not combat, "propagation changed in combat")
        self.propagate = propagate
    end
    function frame:SetFrameStrata() end
    function frame:SetFrameLevel() end
    eventFrames[#eventFrames + 1] = frame
    return frame
end
local layer = { shown = false, hooks = {} }
local function fire(name, ...) for _, hook in ipairs(layer.hooks[name] or {}) do hook(layer, ...) end end
function layer:HookScript(name, hook) self.hooks[name] = self.hooks[name] or {}; table.insert(self.hooks[name], hook) end
function layer:HasScript() return true end
function layer:IsForbidden() return false end
function layer:IsProtected() return false, false end
function layer:IsVisible() return self.shown end
function layer:GetFrameStrata() return "FULLSCREEN_DIALOG" end
function layer:GetFrameLevel() return 1 end
function layer:EnableMouseWheel() end
return {
    layer = layer,
    show = function(shown) layer.shown = shown; fire(shown and "OnShow" or "OnHide") end,
    key = function(key)
        if keyboard and keyboard.shown and keyboard.scripts.OnKeyDown then keyboard.scripts.OnKeyDown(keyboard, key) end
    end,
    mouse = function(button) fire("OnMouseDown", button) end,
    wheel = function(delta) fire("OnMouseWheel", delta) end,
    modifiers = function(a, c, s) alt, ctrl, shift = a, c, s end,
    combat = function(active)
        local event = active and "PLAYER_REGEN_DISABLED" or "PLAYER_REGEN_ENABLED"
        combat = active
        for _, frame in ipairs(eventFrames) do
            if frame.events[event] and frame.scripts.OnEvent then frame.scripts.OnEvent(frame, event) end
        end
    end,
    keyboard = function() return keyboard ~= nil and keyboard.shown end,
    propagates = function() return keyboard == nil or not keyboard.shown or keyboard.propagate end,
}
`)();

let checks = 0;
function check(condition: unknown, message: string) {
    checks++;
    if (!condition) error(message);
}

let step: FrameStep | undefined;
const runtime = createRuntime(() => () => {}, failure => error(failure.reason), undefined, {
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
const keys: string[] = [];
let stopped = 0;
const enabled = ref(true);
const created = withReactiveScope(scope, () => useKeyCapture(chord => { keys.push(chord); },
    { enabled: () => enabled.value, onCombat: () => { stopped++; } }));
if (!created.ok) error(created.reason);
created.value(mock.layer);
check(!mock.keyboard(), "A hidden capture layer leaves the keyboard to the game");
mock.show(true);
check(mock.keyboard() && !mock.propagates(), "A shown capture layer takes every key");

mock.key("LSHIFT");
mock.modifiers(false, false, true);
mock.key("F");
mock.modifiers(true, true, false);
mock.mouse("Button4");
mock.mouse("LeftButton");
mock.modifiers(false, false, false);
mock.wheel(1);
mock.wheel(-1);
mock.key("ESCAPE");
check(keys.join(",") === "SHIFT-F,ALT-CTRL-BUTTON4,MOUSEWHEELUP,MOUSEWHEELDOWN,ESCAPE",
    "Keys, mouse buttons and wheel steps arrive as binding chords; modifiers alone and the left button do not: " + keys.join(","));

enabled.value = false;
drain();
check(mock.propagates(), "Disabling the capture lets keys reach the game again");
mock.key("Q");
check(keys.length === 5 && mock.propagates(), "A disabled capture passes keys through instead of swallowing them");
enabled.value = true;
drain();
check(!mock.propagates(), "Enabling the capture takes keys again while the layer is shown");

mock.combat(true);
check(!mock.keyboard() && stopped === 1, "Combat releases the keyboard and reports the stop");
mock.key("Q");
check(keys.length === 5, "No key is captured in combat");
mock.combat(false);
check(mock.keyboard() && !mock.propagates(), "The capture resumes after combat while the layer stays shown");
mock.key("Q");
check(keys.length === 6, "Keys arrive again after combat");

mock.show(false);
check(!mock.keyboard(), "Hiding the layer releases the keyboard");
check(scope.dispose().ok, "Dispose the capture");
mock.show(true);
mock.key("Z");
check(keys.length === 6 && !mock.keyboard(), "A disposed capture stays inactive");
print("key-capture: " + checks + " checks passed");
