import type { FrameStep } from "../../src/frame-scheduler";
import type { Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { createFrame, type Frame } from "../../wow/frames";
import { secureCommandShortcut, secureOverrideBindings } from "../../wow/secure-bindings";
import { secureClickPassthrough, secureFlyout, secureKeyPress, secureToggle } from "../../wow/secure-clicks";
import { ref } from "../../src";
import { bindSecureActionSlot } from "../../wow/action-button";
import type { Button } from "../../wow/frames";
import { secureActionPaging, stateDriver } from "../../wow/secure-state";
import { secureTargetVisibility } from "../../wow/secure-target-visibility";
import type { SecureButton } from "../../wow/secure-transaction";

interface TestFrame extends SecureButton {
    name: string;
    shown: boolean;
    height: number;
    anchor?: string;
    originalClicks: number;
    binds: Record<string, string | undefined>;
    phases: string;
}

interface Mock {
    commandOwner(this: void): TestFrame;
    frame(this: void, name?: string, parent?: TestFrame, stateTemplate?: boolean, explicit?: boolean): TestFrame;
    click(this: void, frame: TestFrame, button: string, down: boolean): void;
    combat(this: void, active: boolean | "unreadable"): void;
    regen(this: void): void;
    show(this: void, frame: TestFrame): void;
    blizzardShow(this: void, frame: TestFrame): void;
    set(this: void, frame: TestFrame, key: string, value?: unknown): void;
    state(this: void, frame: TestFrame, state: string, value: string): void;
    golden(this: void, frame: TestFrame, script: string, expected: string, post?: string): void;
    attributeGolden(this: void, frame: TestFrame, attribute: string, expected: string): void;
    driver(this: void, frame: TestFrame, state: string): string | undefined;
    driverWrites(this: void, frame: TestFrame, state: string): number;
    reject(this: void, operation: string): void;
    writes(this: void): number;
    eventFrames(this: void): number;
    foreign(this: void, frame: TestFrame): void;
    uncover(this: void, frame: TestFrame): void;
    depth(this: void, frame: TestFrame, script: string): number;
    lastAction(this: void, frame: TestFrame): string | undefined;
    trace(this: void): string;
    resetTrace(this: void): void;
}

declare function loadstring(this: void, source: string): (this: void) => Mock;
declare function error(this: void, message: string): never;

const mock = loadstring(`
local frames, handles, wrappers = {}, {}, {}
local opaque, lockdown, secureDepth, event = {}, false, 0, nil
local writes, eventFrames, denied, log = 0, 0, nil, {}

local function trace(value) log[#log + 1] = value end
local function write()
    assert(lockdown == false or secureDepth > 0, "protected write during lockdown")
    writes = writes + 1
end
local function reject(operation)
    if denied == operation then denied = nil; error(operation .. " failed") end
end
function InCombatLockdown() return lockdown end
function issecretvalue(value) return value == opaque end
function geterrorhandler() return function(problem) error(problem) end end
function GetActionInfo(slot)
    if slot == 1 then return "item", 56225 end
    if slot == 13 then return "outfit", 8501 end
    return "spell", 1234
end
local function outfitIndex(id) if id == 8501 then return 3 end end

local function compile(body, arguments, owner)
    assert(not body:match("function"), "The function keyword is not permitted")
    assert(not body:match("[{}]"), "Direct table creation is not permitted")
    local env = setmetatable({ type = type, tonumber = tonumber, control = owner.handle,
        GetActionInfo = GetActionInfo, GetTransmogOutfitIndex = outfitIndex }, {
        __index = function(_, key) error("unexpected restricted global: " .. key) end,
        __newindex = function(_, key) error("unexpected restricted assignment: " .. key) end,
    })
    local chunk = assert(loadstring("return function(" .. arguments .. ")\\n" .. body .. "\\nend"))
    return setfenv(chunk, env)()
end

local function run(body, arguments, owner, ...)
    local fn = compile(body, arguments, owner)
    secureDepth = secureDepth + 1
    local okay, result, message = pcall(fn, ...)
    secureDepth = secureDepth - 1
    if not okay then error(result) end
    return result, message
end

local function normalize(body)
    return (body:gsub(" ~= %d+ then return end", " ~= <id> then return end"):gsub("%s+", " "):match("^%s*(.-)%s*$"))
end

local methods, handleMethods = {}, {}
function methods:GetName() return self.name end
function methods:IsProtected() return self.protected, self.explicit end
function methods:IsForbidden() return self.forbidden == true end
function methods:HasAccessConstraints() return false end
function methods:HasAnyForbiddenAspects() return false end
function methods:GetParent() return self.parent end
function methods:HasScript(script)
    return script == "OnClick" or script == "OnShow" or script == "OnHide" or script == "OnAttributeChanged" or script == "OnEnter" or script == "OnLeave"
end
function methods:SetScript(script, handler) self.scripts[script] = handler end
function methods:RegisterForDrag() end
function methods:GetScript(script) return self.scripts[script] end
function methods:GetAttribute(key) return self.attrs[key] end
function methods:SetAttribute(key, value)
    write()
    self.attrs[key] = value
    if self.scripts.OnAttributeChanged then self.scripts.OnAttributeChanged(self, key, value) end
    for _, hook in ipairs(self.hooks and self.hooks.OnAttributeChanged or {}) do hook(self, key, value) end
    reject("attribute " .. key)
end
function methods:HookScript(script, hook)
    self.hooks = self.hooks or {}
    self.hooks[script] = self.hooks[script] or {}
    table.insert(self.hooks[script], hook)
end
function methods:IsShown() return self.shown end
function methods:Show()
    write()
    if self.shown then return end
    self.shown = true
    trace("show " .. (self.name or "?"))
    if self.scripts.OnShow then self.scripts.OnShow(self) end
end
function methods:Hide()
    write()
    if not self.shown then return end
    self.shown = false
    trace("hide " .. (self.name or "?"))
    if self.scripts.OnHide then self.scripts.OnHide(self) end
end
function methods:RegisterForClicks(...)
    write()
    self.phases = table.concat({ ... }, ",")
    reject("register clicks")
end
function handleMethods:GetAttribute(key) return handles[self]:GetAttribute(key) end
function handleMethods:SetAttribute(key, value)
    assert(key:sub(1, 1) ~= "_")
    handles[self]:SetAttribute(key, value)
end
function handleMethods:GetFrameRef(ref) return handles[self]:GetAttribute("frameref-" .. ref) end
function handleMethods:GetName() return handles[self]:GetName() end
function handleMethods:IsShown() return handles[self]:IsShown() end
function handleMethods:Show() handles[self]:Show() end
function handleMethods:Hide() handles[self]:Hide() end
function handleMethods:Raise() write() end
function handleMethods:SetHeight(height) write(); handles[self].height = height end
function handleMethods:ClearAllPoints() write(); handles[self].anchor = nil end
function handleMethods:SetPoint(point, frame, targetPoint, x, y)
    write()
    handles[self].anchor = table.concat({ point, handles[frame].name, targetPoint, x, y }, ":")
end
function handleMethods:SetBindingClick(priority, key, target, button)
    assert(type(target) == "string")
    SetOverrideBindingClick(handles[self], priority, key, target, button)
end
function handleMethods:ClearBindings() ClearOverrideBindings(handles[self]) end
function handleMethods:ChildUpdate(script, message)
    local header = handles[self]
    for _, child in ipairs(header.children) do
        local body = child:GetAttribute("_childupdate-" .. script)
        if body then run(body, "self,scriptid,message", header, child.handle, script, message) end
    end
end

function SecureHandler_StateOnAttributeChanged(frame, key, value)
    local state = key:match("^state%-(.+)$")
    local body = state and frame:GetAttribute("_onstate-" .. state)
    if body then run(body, "self,stateid,newstate", frame, frame.handle, state, value) end
end
local function newFrame(name, parent, stateTemplate, explicit)
    local frame = setmetatable({
        name = name, parent = parent, protected = true, explicit = explicit ~= false, attrs = {}, scripts = {}, children = {},
        binds = {}, drivers = {}, driverWrites = {}, phases = "AnyUp", originalClicks = 0,
    }, { __index = methods })
    frame.shown = false
    frame.handle = setmetatable({}, {
        __index = function(_, key) return assert(handleMethods[key], "unexpected restricted method: " .. key) end,
    })
    handles[frame.handle] = frame
    if name then frames[name] = frame end
    if parent then table.insert(parent.children, frame) end
    if stateTemplate then frame.scripts.OnAttributeChanged = SecureHandler_StateOnAttributeChanged end
    frame.scripts.OnClick = function(self, button, down)
        self.originalClicks = self.originalClicks + 1
        self.last = button .. ":" .. tostring(down)
        trace("click " .. (name or "?"))
    end
    return frame
end

function CreateFrame(kind, name, parent, template)
    if kind == "Frame" and template == "EditModeBagsSystemTemplate" then
        local frame = newFrame(name, parent, false, false)
        frame.protected = false
        return frame
    end
    if kind == "Frame" and template == "SecureHandlerStateTemplate" then
        local frame = newFrame(name, parent, true)
        frame.scripts.OnAttributeChanged = function(...) SecureHandler_StateOnAttributeChanged(...) end
        return frame
    end
    assert(lockdown == false and kind == "Frame" and name == nil and parent == nil and template == nil)
    eventFrames = eventFrames + 1
    event = {}
    function event:SetScript(script, runEvent) assert(script == "OnEvent"); self.runEvent = runEvent end
    function event:RegisterEvent(name) assert(name == "PLAYER_REGEN_ENABLED"); self.listening = true end
    function event:UnregisterEvent(name) assert(name == "PLAYER_REGEN_ENABLED"); self.listening = false end
    return event
end

function SecureHandlerSetFrameRef(frame, label, reference)
    assert(reference and reference.handle)
    frame:SetAttribute("frameref-" .. label, reference.handle)
end
function SecureHandlerWrapScript(frame, script, header, pre, post)
    write()
    assert(header.explicit)
    local prior = frame.scripts[script]
    local args = script == "OnClick" and "self,button,down" or "self"
    assert(compile(pre, args, header))
    if post then assert(compile(post, "self,message,button,down", header)) end
    local wrapper = function(self, button, down)
        local result, message = run(pre, args, header, self.handle, button, down)
        if result == false then return end
        if result and script == "OnClick" then button = tostring(result) end
        if prior then prior(self, button, down) end
        if message ~= nil and post then run(post, "self,message,button,down", header, self.handle, message, button, down) end
    end
    wrappers[wrapper] = { prior = prior, pre = pre, post = post, header = header }
    frame.scripts[script] = wrapper
    reject("wrap " .. script)
end
function SecureHandlerUnwrapScript(frame, script)
    write()
    local wrap = assert(wrappers[frame.scripts[script]], "must own the top wrap")
    frame.scripts[script] = wrap.prior
    return wrap.header, wrap.pre, wrap.post
end
local commandOwner
function SetOverrideBinding(frame, priority, key, command)
    write()
    assert(priority == false)
    commandOwner = frame
    frame.binds[key] = command
    reject("command " .. key)
end
function SetOverrideBindingClick(frame, priority, key, name, button)
    write()
    assert(frames[name] and type(priority) == "boolean")
    frame.binds[key] = table.concat({ name, button or "LeftButton", tostring(priority) }, ":")
    reject("binding " .. key)
end
function ClearOverrideBindings(frame) write(); frame.binds = {} end
local function state(frame, key, raw)
    if key == "visibility" then
        if raw == "show" then frame:Show(); frame:SetAttribute("statehidden", nil)
        elseif raw == "hide" then frame:Hide(); frame:SetAttribute("statehidden", true) end
    else
        local name = "state-" .. key
        local value = tonumber(raw) or raw
        if value == "nil" then value = nil end
        if frame:GetAttribute(name) ~= value then frame:SetAttribute(name, value) end
    end
end
function RegisterStateDriver(frame, key, macro)
    write()
    frame.drivers[key] = macro
    frame.driverWrites[key] = (frame.driverWrites[key] or 0) + 1
    local value = macro:match("([^; ]+)%s*$")
    if value then state(frame, key, value) end
    reject("driver " .. key)
end
function UnregisterStateDriver(frame, key) write(); frame.drivers[key] = nil end

return {
    frame = newFrame,
    commandOwner = function() return commandOwner end,
    click = function(frame, button, down) frame.scripts.OnClick(frame, button, down) end,
    combat = function(active) if active == "unreadable" then lockdown = opaque else lockdown = active end end,
    regen = function() if event and event.listening then event.runEvent(event, "PLAYER_REGEN_ENABLED") end end,
    show = function(frame) frame:Show() end,
    blizzardShow = function(frame)
        secureDepth = secureDepth + 1
        frame:Show()
        secureDepth = secureDepth - 1
    end,
    set = function(frame, key, value) frame:SetAttribute(key, value) end,
    state = function(frame, key, value)
        assert(frame.drivers[key], "no registered driver " .. key)
        secureDepth = secureDepth + 1
        state(frame, key, value)
        secureDepth = secureDepth - 1
    end,
    golden = function(frame, script, expected, post)
        local wrap = assert(wrappers[frame.scripts[script]])
        assert(normalize(wrap.pre) == normalize(expected), script .. " pre: " .. wrap.pre)
        assert((wrap.post and normalize(wrap.post)) == (post and normalize(post)), script .. " post: " .. tostring(wrap.post))
    end,
    attributeGolden = function(frame, key, expected)
        assert(normalize(frame:GetAttribute(key)) == normalize(expected), key)
    end,
    driver = function(frame, key) return frame.drivers[key] end,
    driverWrites = function(frame, key) return frame.driverWrites[key] or 0 end,
    reject = function(operation) denied = operation end,
    writes = function() return writes end,
    eventFrames = function() return eventFrames end,
    foreign = function(frame)
        SecureHandlerWrapScript(frame, "OnClick", frame, "return nil")
    end,
    uncover = function(frame) SecureHandlerUnwrapScript(frame, "OnClick") end,
    depth = function(frame, script)
        local count, current = 0, frame.scripts[script]
        while wrappers[current] do count, current = count + 1, wrappers[current].prior end
        return count
    end,
    lastAction = function(frame) return frame.last end,
    trace = function() return table.concat(log, ",") end,
    resetTrace = function() log = {} end,
}
`)();

function check(condition: unknown, message: string) {
    if (!condition) error(message);
}

function get<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

let step: FrameStep | undefined;
const runtime = createRuntime(() => () => {}, failure => error(failure.reason), undefined, {
    driver: { start(run) {
        step = run;
        return () => { if (step === run) step = undefined; };
    } },
});
const owner = runtime.scope();

function regen() {
    mock.combat(false);
    mock.regen();
    const run = step;
    if (run && run() === undefined && step === run) step = undefined;
}

const clickGuard = 'if self:GetAttribute("kumi-secure-OnClick") ~= <id> then return end';
const showGuard = 'if self:GetAttribute("kumi-secure-OnShow") ~= <id> then return end';
const hideGuard = 'if self:GetAttribute("kumi-secure-OnHide") ~= <id> then return end';
const trigger = mock.frame("Toggle");
const popup = mock.frame("Popup");
const catcher = mock.frame("Catcher");
const toggleScope = owner.fork();
const toggleOptions = { scope: toggleScope, cleanupScope: owner, escapeCloses: true, catcher };
const toggle = get(secureToggle(trigger, popup, toggleOptions));
check(get(secureToggle(trigger, popup, toggleOptions)) === toggle && mock.depth(trigger, "OnClick") === 1 && mock.eventFrames() === 1,
    "Repeated installation keeps one native wrapper and one prewarmed event frame");
mock.golden(trigger, "OnClick", `${clickGuard}
    local popup = control:GetFrameRef("kumi-popup")
    if popup:IsShown() then popup:Hide() else popup:Show() end
    return false`);
mock.golden(catcher, "OnClick", `${clickGuard} control:Hide() return false`);
mock.golden(popup, "OnShow", `${showGuard}
    local catcher = self:GetFrameRef("kumi-catcher")
    catcher:Show()
    self:Raise()
    self:SetBindingClick(true, "ESCAPE", catcher:GetName())`);
mock.golden(popup, "OnHide", `${hideGuard} self:ClearBindings() self:GetFrameRef("kumi-catcher"):Hide()`);
mock.combat(true);
mock.click(trigger, "LeftButton", false);
check(popup.shown && catcher.shown && popup.binds.ESCAPE === "Catcher:LeftButton:true" && trigger.originalClicks === 0,
    "A restricted toggle shows its catcher and binds Escape, suppressing the original action");
mock.click(catcher, "LeftButton", true);
check(!popup.shown && !catcher.shown && popup.binds.ESCAPE === undefined, "Escape closes and releases the temporary binding");
const untouched = mock.writes();
get(toggleScope.dispose());
check(mock.writes() === untouched && mock.depth(trigger, "OnClick") === 1, "Scope close performs no protected writes in combat");
regen();
check(mock.depth(trigger, "OnClick") === 0 && trigger.GetAttribute("frameref-kumi-popup") === undefined
    && popup.GetAttribute("frameref-kumi-catcher") === undefined, "Regen releases wraps and clears owned frame-reference attributes");
get(toggle.dispose());

const key = mock.frame("Key");
key.RegisterForClicks("RightButtonUp");
const press = get(secureKeyPress(key, { keyDown: true, attribute: "metKeyDown", clicks: ["RightButtonUp"], scope: owner }));
const pressGolden = `local wanted = false
    if button == "Keybind" then
        wanted = self:GetAttribute("metKeyDown") and true or false
        button = "LeftButton"
    end
    local pressed = down and true or false
    if pressed ~= wanted then return false end
    self:SetAttribute("useOnKeyDown", pressed)`;
mock.golden(key, "OnClick", `${clickGuard} ${pressGolden} return button`);
check(key.phases === "AnyUp,AnyDown", "KeyPress registers both native click phases");
mock.click(key, "Keybind", true);
mock.click(key, "Keybind", false);
check(mock.lastAction(key) === "LeftButton:true" && key.GetAttribute("useOnKeyDown") === true, "Keybind down aliases LeftButton");
mock.click(key, "RightButton", true);
mock.click(key, "RightButton", false);
check(mock.lastAction(key) === "RightButton:false" && key.GetAttribute("useOnKeyDown") === false, "Mouse clicks keep their buttons and use release");
mock.set(key, "metKeyDown", undefined);
mock.click(key, "Keybind", false);
check(mock.lastAction(key) === "LeftButton:false", "A missing key-down flag falls back to key release");
get(press.update(false));
get(press.dispose());
check(key.phases === "RightButtonUp" && key.GetAttribute("useOnKeyDown") === undefined, "Disposal restores click registration and transient attributes");

const target = mock.frame("CloseTarget");
const pass = mock.frame("Pass");
const passthrough = get(secureClickPassthrough(pass, { scope: owner, closeAfter: target }));
mock.golden(pass, "OnClick", `${clickGuard} return nil, true`, `${clickGuard} control:GetFrameRef("kumi-popup"):Hide()`);
mock.show(target);
mock.resetTrace();
mock.click(pass, "RightButton", false);
check(mock.trace() === "click Pass,hide CloseTarget", "The original click runs once before the post-body closes its target");
get(passthrough.dispose());

const menu = createFrame("Frame", "Flyout", undefined, "SecureHandlerStateTemplate") as unknown as TestFrame;
const menuCatcher = mock.frame("FlyoutCatcher");
const slots = [mock.frame("SlotA", menu), mock.frame("SlotB", menu)];
const first = mock.frame("Alias");
const second = mock.frame("Alias");
const flyoutOptions = { popup: menu, catcher: menuCatcher, slots, scope: owner, keyPress: { keyDown: true }, closeOnCombat: true };
const foreignMenu = mock.frame("ForeignFlyout", undefined, true);
const foreignCatcher = mock.frame("ForeignFlyoutCatcher");
const foreignButton = mock.frame("ForeignFlyoutButton");
const foreignSlot = mock.frame("ForeignFlyoutSlot", foreignMenu);
const foreignOptions = { ...flyoutOptions, popup: foreignMenu, catcher: foreignCatcher, slots: [foreignSlot], actions: [{ kind: "spell", id: 7 }] as const };
check(!secureFlyout(foreignButton, foreignOptions).ok, "A foreign frame cannot prove its combat close template");
const foreign = get(secureFlyout(foreignButton, { ...foreignOptions, closeOnCombat: false }));
mock.click(foreignButton, "Keybind", true);
check(foreignMenu.shown && mock.driver(foreignMenu, "kumi-flyout-combat") === undefined,
    "A foreign popup can open without a combat close driver");
get(foreign.dispose());
const firstFlyout = get(secureFlyout(first, { ...flyoutOptions, actions: [{ kind: "spell", id: 17 }, { kind: "action", id: 29 }], side: "left" }));
const secondFlyout = get(secureFlyout(second, { ...flyoutOptions, actions: [{ kind: "spell", id: 2 }] }));
mock.golden(first, "OnClick", `${clickGuard} ${pressGolden}
    local count = self:GetAttribute("metflyout-count")
    if count and count > 0 then
        local popup = control:GetFrameRef("kumi-popup")
        local owner = self:GetAttribute("kumi-secure-OnClick")
        if popup:IsShown() and popup:GetAttribute("kumi-secure-flyout-owner") == owner then
            popup:Hide()
            return false
        end
        for index = 1, 2 do
            local slot = popup:GetFrameRef("kumi-slot" .. index)
            if index <= count then
                local spell = self:GetAttribute("metflyout-spell" .. index)
                local action = self:GetAttribute("metflyout-action" .. index)
                slot:SetAttribute("spell", spell)
                slot:SetAttribute("action", action)
                slot:SetAttribute("type", action and "action" or "spell")
                slot:Show()
            else
                slot:SetAttribute("spell", nil)
                slot:SetAttribute("action", nil)
                slot:Hide()
            end
        end
        popup:SetAttribute("owner", self:GetName())
        popup:SetAttribute("kumi-secure-flyout-owner", owner)
        popup:SetHeight(count * 38 + 2)
        popup:ClearAllPoints()
        if self:GetAttribute("metflyout-side") == "left" then
            popup:SetPoint("RIGHT", self, "LEFT", -4, 0)
        else
            popup:SetPoint("BOTTOM", self, "TOP", 0, 4)
        end
        popup:Show()
        popup:Raise()
        return false
    end
    return button`);
mock.golden(slots[0], "OnClick", `${clickGuard} return nil, true`, `${clickGuard} control:Hide()`);
mock.attributeGolden(menu, "_onstate-kumi-flyout-combat", "if newstate == 1 then self:Hide() end");
check(mock.driver(menu, "kumi-flyout-combat") === "[combat] 1; 0" && mock.driverWrites(menu, "kumi-flyout-combat") === 1,
    "The popup shares one named combat-entry state driver");
mock.click(first, "Keybind", true);
check(menu.shown && menu.binds.ESCAPE !== undefined, "The popup is open as combat begins");
mock.combat(true);
mock.state(menu, "kumi-flyout-combat", "1");
check(!menu.shown && !menuCatcher.shown && menu.binds.ESCAPE === undefined, "Combat entry closes the popup and clears Escape");
mock.click(first, "Keybind", false);
check(!menu.shown, "Flyout ignores the wrong keyboard phase");
mock.click(first, "Keybind", true);
mock.state(menu, "kumi-flyout-combat", "1");
check(menu.shown && menu.height === 78 && menu.anchor === "RIGHT:Alias:LEFT:-4:0"
    && slots[0].GetAttribute("spell") === 17 && slots[1].GetAttribute("action") === 29 && slots[1].GetAttribute("type") === "action",
    "Secure clicks can reopen the spell/action slots in combat with their left anchor and height");
mock.click(second, "Keybind", true);
check(menu.shown && menu.height === 40 && menu.anchor === "BOTTOM:Alias:TOP:0:4"
    && slots[0].GetAttribute("spell") === 2 && !slots[1].shown, "A second trigger with the same name switches owners");
mock.click(second, "Keybind", true);
check(!menu.shown, "Clicking the current owner again closes the popup");
mock.click(second, "Keybind", true);
mock.click(slots[0], "LeftButton", false);
check(!menu.shown && mock.lastAction(slots[0]) === "LeftButton:false", "An installed slot runs its original secure click, then closes the popup");
check(!firstFlyout.update([], "up").ok && !firstFlyout.setKeyDown(false).ok, "Flyout settings wait for the caller's protected queue");
regen();
mock.reject("attribute metflyout-count");
check(!firstFlyout.update([], "up").ok && first.GetAttribute("metflyout-count") === 2 && first.GetAttribute("metflyout-spell1") === 17,
    "A failed multi-attribute update restores prior flyout data");
get(firstFlyout.update([], "up"));
get(firstFlyout.setKeyDown(false));
mock.click(first, "Keybind", false);
check(mock.lastAction(first) === "LeftButton:false" && !menu.shown, "Empty flyout passes the already-aliased click to the native action");
get(firstFlyout.dispose());
check(mock.depth(slots[0], "OnClick") === 1 && mock.driver(menu, "kumi-flyout-combat") !== undefined,
    "One trigger release leaves the shared popup and combat driver usable");
mock.combat(true);
const beforeFlyoutRelease = mock.writes();
get(secondFlyout.dispose());
check(mock.driver(menu, "kumi-flyout-combat") !== undefined && mock.writes() === beforeFlyoutRelease,
    "Releasing the last trigger in combat defers the shared driver and slot cleanup");
regen();
check(mock.depth(slots[0], "OnClick") === 0 && menu.GetAttribute("frameref-kumi-slot1") === undefined
    && mock.driver(menu, "kumi-flyout-combat") === undefined && menu.GetAttribute("_onstate-kumi-flyout-combat") === undefined,
    "Last trigger releases slots, popup and combat driver");

const ordinary = mock.frame("OrdinaryAction");
mock.set(ordinary, "metflyout-spell1", 55);
mock.reject("driver kumi-flyout-combat");
check(!secureFlyout(ordinary, flyoutOptions).ok && mock.driver(menu, "kumi-flyout-combat") === undefined
    && menu.GetAttribute("_onstate-kumi-flyout-combat") === undefined && mock.depth(slots[0], "OnClick") === 0,
    "Partial combat driver setup rolls back the popup, slots and shared registration");
const ordinaryFlyout = get(secureFlyout(ordinary, flyoutOptions));
check(ordinary.GetAttribute("metflyout-count") === undefined && ordinary.GetAttribute("metflyout-spell1") === 55
    && ordinary.GetAttribute("metflyout-side") === undefined && !secureFlyout(ordinary, { ...flyoutOptions, actions: [] }).ok,
    "An absent action list preserves original data and leaves an ordinary button's count nil");
mock.click(ordinary, "Keybind", true);
check(!menu.shown && mock.lastAction(ordinary) === "LeftButton:true", "An untouched ordinary button passes the click through");
get(ordinaryFlyout.update([], "up"));
check(ordinary.GetAttribute("metflyout-count") === 0 && ordinary.GetAttribute("metflyout-spell1") === undefined,
    "Updating with an explicit empty list sets the count to zero");
get(ordinaryFlyout.dispose());
check(ordinary.GetAttribute("metflyout-count") === undefined && ordinary.GetAttribute("metflyout-spell1") === 55,
    "Disposal restores the original flyout attribute values");
const empty = get(secureFlyout(ordinary, { ...flyoutOptions, actions: [] }));
check(ordinary.GetAttribute("metflyout-count") === 0, "An explicit empty list sets zero during setup");
get(empty.dispose());

const fullSlots = Array.from({ length: 12 }, (_, index) => mock.frame("FullSlot" + index, menu));
const fullActions = fullSlots.map((_, index) => ({ kind: "spell" as const, id: index + 1 }));
const fullOptions = { popup: menu, catcher: menuCatcher, slots: fullSlots, actions: fullActions, scope: owner };
const full = get(secureFlyout(first, fullOptions));
check(get(secureFlyout(first, { ...fullOptions, actions: [...fullActions] })) === full
    && !secureFlyout(first, { ...fullOptions, actions: fullActions.slice(1) }).ok
    && !full.update([...fullActions, fullActions[0]], "up").ok,
    "Reinstallation compares all actions even without key press options, and rejects more than twelve actions");
mock.click(first, "LeftButton", false);
check(menu.height === 458 && fullSlots[11].GetAttribute("spell") === 12, "Flyout can populate the final slot");
get(full.dispose());

const header = mock.frame("Header", undefined, true);
const a = mock.frame("FirstAction", header);
const b = mock.frame("SecondAction", header);
mock.set(a, "action", 73);
mock.set(b, "action", 74);
mock.set(a, "index", 51);
mock.set(header, "state-page", 2);
const pages: number[] = [];
const paging = get(secureActionPaging(header, { scope: owner, buttons: [a, b], slotsPerPage: 12, macroCondition: "[bar:3] 3; 2",
    onPage: page => { pages.push(page); } }));
check(pages.length === 1 && pages[0] === 2, "Paging reports the initial page once");
mock.attributeGolden(header, "_onstate-page", 'if type(newstate) == "number" and newstate > 0 then control:ChildUpdate("actionpage", newstate) end');
mock.attributeGolden(a, "_childupdate-actionpage", 'self:SetAttribute("action", self:GetAttribute("index") + (message - 1) * 12)');
check(a.GetAttribute("action") === 13 && b.GetAttribute("action") === 14 && a.GetAttribute("index") === 1,
    "Paging initializes even if a prior state has the same page, preserving the twelve-slot calculation");
mock.combat(true);
mock.state(header, "page", "3");
check(a.GetAttribute("action") === 25 && b.GetAttribute("action") === 26, "Native state updates page secure children in combat");
check(pages.length === 2 && pages[1] === 3, "Paging reports a page change made by the driver in combat");
regen();
get(paging.update("4"));
check(a.GetAttribute("action") === 37, "Paging can replace macro conditions");
get(paging.dispose());
check(a.GetAttribute("index") === 51 && a.GetAttribute("action") === 73 && b.GetAttribute("action") === 74
    && mock.driver(header, "page") === undefined && header.GetAttribute("_onstate-page") === undefined,
    "Paging restores the static action, position and prior handler state on release");
mock.set(header, "state-page", 5);
check(pages.length === 3, "A released paging installation stops reporting pages");

const slotHeader = mock.frame("SlotHeader", undefined, true);
const slotButton = mock.frame("SlotButton", slotHeader);
const slotChoice = ref<number | undefined>(1);
const slotScope = owner.fork();
check(bindSecureActionSlot(slotButton as unknown as Button, slotScope, slotChoice) === undefined, "An action slot button binds before its paging");
const slotPress = get(secureKeyPress(slotButton, { keyDown: false, scope: slotScope }));
mock.click(slotButton, "RightButton", false);
check(slotButton.GetAttribute("*type2") === "item" && slotButton.GetAttribute("*item2") === "item:56225",
    "A slot routes right-click on an inventory item and composes with key press routing");
const slotPaging = get(secureActionPaging(slotHeader, { scope: slotScope, cleanupScope: owner, buttons: [slotButton], slotsPerPage: 12, macroCondition: "2" }));
check(slotButton.GetAttribute("action") === 13, "Paging moves the action slot button");
mock.combat(true);
mock.click(slotButton, "RightButton", false);
check(slotButton.GetAttribute("*type2") === "outfit" && slotButton.GetAttribute("*outfit-index2") === 3
    && slotButton.GetAttribute("*item2") === undefined && slotButton.GetAttribute("*checkmouseovercast2") === false,
    "A paged outfit resolves the new slot in combat and skips mouseover targeting");
regen();
slotChoice.value = 37;
regen();
check(slotButton.GetAttribute("action") === 13, "A paged action slot button keeps the paging's slot");
get(slotPaging.dispose());
regen();
check(slotButton.GetAttribute("action") === 37, "A released paging hands over the slot the binding chose meanwhile");
mock.click(slotButton, "RightButton", false);
check(slotButton.GetAttribute("*type2") === undefined && slotButton.GetAttribute("*outfit-index2") === undefined
    && slotButton.GetAttribute("*checkmouseovercast2") === undefined && slotButton.GetAttribute("checkmouseovercast") === true,
    "A regular slot clears attributes owned by the previous outfit");
get(slotPress.dispose());
check(slotScope.dispose().ok && mock.depth(slotButton, "OnClick") === 0, "Dispose both action slot click handlers");

const visibilityFrame = mock.frame("Visibility");
const visibility = get(stateDriver(visibilityFrame, "visibility", "[combat] hide; show", { scope: owner }));
check(mock.driver(visibilityFrame, "visibility") === "[combat] hide; show" && visibilityFrame.shown,
    "Visibility driver registers an exact native macro condition");
mock.reject("driver visibility");
check(!visibility.update("hide").ok && mock.driver(visibilityFrame, "visibility") === "[combat] hide; show"
    && visibilityFrame.shown, "A partially installed state driver restores its previous condition");
get(visibility.dispose());
check(!visibilityFrame.shown && mock.driver(visibilityFrame, "visibility") === undefined, "Visibility disposal unregisters and restores visibility");
const custom = get(stateDriver(header, "custom", "[stance:1] 2; 1", { scope: owner }));
check(mock.driver(header, "custom") === "[stance:1] 2; 1" && header.GetAttribute("state-custom") === 1, "A custom state uses the native state attribute");
get(custom.dispose());

const stockBar = createFrame("Frame", "StockBags", undefined, "EditModeBagsSystemTemplate") as Frame & TestFrame;
const visibilityController = createFrame("Frame", "StockBagsDriver", undefined, "SecureHandlerStateTemplate") as Frame & TestFrame;
stockBar.anchor = "Blizzard original anchor";
mock.show(stockBar);
const targetOptions = { shown: false, scope: owner };
check(!secureTargetVisibility(header, stockBar, targetOptions).ok, "A foreign controller cannot claim a native visibility target");
const targetVisibility = get(secureTargetVisibility(visibilityController, stockBar, targetOptions));
const [stockProtected] = stockBar.IsProtected();
check(!stockBar.shown && mock.driver(visibilityController, "vis") === "hide" && stockProtected === false,
    "An owned controller can hide the readable, unprotected Edit Mode bar");
mock.blizzardShow(stockBar);
get(targetVisibility.setShown(false));
check(stockBar.shown, "Re-registering an unchanged state does not force another hide after Blizzard re-shows the target");
get(targetVisibility.setShown(true));
get(targetVisibility.setShown(false));
check(!stockBar.shown, "A changed state hides the re-shown target again");
mock.combat(true);
mock.blizzardShow(stockBar);
const beforeVisibility = mock.writes();
const beforeDrivers = mock.driverWrites(visibilityController, "vis");
get(targetVisibility.setShown(false));
get(targetVisibility.setShown(true));
check(stockBar.shown && mock.writes() === beforeVisibility, "Re-show in combat stays in place and requests perform no native writes");
regen();
check(stockBar.shown && mock.driverWrites(visibilityController, "vis") === beforeDrivers + 1
    && mock.driver(visibilityController, "vis") === "show", "Regen applies only the latest target visibility request");
get(targetVisibility.setShown(false));
mock.combat(true);
get(targetVisibility.setShown(true));
get(targetVisibility.dispose());
check(!stockBar.shown && mock.driver(visibilityController, "vis") === "hide" && !targetVisibility.setShown(false).ok,
    "Disposal takes precedence over a pending update and waits out combat");
regen();
check(stockBar.shown && stockBar.anchor === "Blizzard original anchor" && stockBar.GetParent() === undefined
    && mock.driver(visibilityController, "vis") === undefined
    && visibilityController.GetAttribute("frameref-kumi-visibility-target") === undefined,
    "Disposal restores only original visibility and retires the driver and its reference");
mock.reject("driver vis");
check(!secureTargetVisibility(visibilityController, stockBar, targetOptions).ok
    && stockBar.shown && mock.driver(visibilityController, "vis") === undefined,
    "A partial visibility setup rolls back the target and driver");

const commandScope = owner.fork();
const command = get(secureCommandShortcut("INTERACTTARGET", { scope: commandScope }));
get(command.update("G"));
const commandOwner = mock.commandOwner();
check(commandOwner.binds.G === "INTERACTTARGET" && mock.driver(commandOwner, "kumicommandcombat") === "[combat] 1; 0",
    "A native command uses an independent temporary binding with a combat driver");
check(!command.update("bad key").ok && commandOwner.binds.G === "INTERACTTARGET", "Invalid input leaves the current shortcut alone");
get(command.update("SHIFT-G"));
check(commandOwner.binds.G === undefined && commandOwner.binds["SHIFT-G"] === "INTERACTTARGET", "Rebind replaces only the owned key");
mock.combat(true);
mock.state(commandOwner, "kumicommandcombat", "1");
check(commandOwner.binds["SHIFT-G"] === undefined && !command.update("G").ok, "The secure handler releases the command in combat");
regen();
check(commandOwner.binds.G === undefined, "Leaving combat does not reactivate an ended session");
get(command.update("G"));
get(command.update());
check(commandOwner.binds.G === undefined, "A session can pause without changing a saved key");
mock.reject("command Y");
check(!command.update("Y").ok && commandOwner.binds.Y === undefined, "A failed native update releases partial bindings");
get(command.update("G"));
get(commandScope.dispose());
check(commandOwner.binds.G === undefined && mock.driver(commandOwner, "kumicommandcombat") === undefined && !command.update("G").ok,
    "Scope teardown releases its key and combat driver");

const bindingOwner = mock.frame("Bindings");
const bindingScope = owner.fork();
const bindOptions = { scope: bindingScope, cleanupScope: bindingScope };
const anOverride = get(secureOverrideBindings(bindingOwner, [{ key: "X", button: a }], bindOptions));
check(!secureOverrideBindings(bindingOwner, [{ key: "X", button: a, priority: true }], bindOptions).ok,
    "An omitted mouse button does not hide a later priority change from the installation identity");
get(anOverride.dispose());
const overrides = get(secureOverrideBindings(bindingOwner, [{ key: "SHIFT-X", button: a, mouseButton: "Keybind" }], bindOptions));
check(bindingOwner.binds["SHIFT-X"] === "FirstAction:Keybind:false", "Override binding preserves the named button and click alias");
mock.reject("binding Y");
check(!overrides.update([{ key: "Y", button: b }]).ok && bindingOwner.binds.Y === undefined
    && bindingOwner.binds["SHIFT-X"] === "FirstAction:Keybind:false", "Partial override failure restores owned native bindings");
get(overrides.update([{ key: "Z", button: b, priority: true }]));
check(bindingOwner.binds.Z === "SecondAction:LeftButton:true" && bindingOwner.binds["SHIFT-X"] === undefined,
    "Replacement drops the old override and preserves native priority and default button");
mock.combat("unreadable");
const beforeDeferred = mock.writes();
get(bindingScope.dispose());
check(bindingOwner.binds.Z !== undefined && mock.writes() === beforeDeferred, "Unreadable lockdown defers native binding release");
regen();
check(bindingOwner.binds.Z === undefined, "Deferred binding disposal clears the native owner even after its scope closes");

const failed = mock.frame("Failed");
mock.set(failed, "metKeyDown", false);
mock.reject("register clicks");
check(!secureKeyPress(failed, { keyDown: true, scope: owner }).ok && failed.phases === "AnyUp"
    && mock.depth(failed, "OnClick") === 0 && failed.GetAttribute("metKeyDown") === false,
    "A partial key press setup rolls back clicks, attributes and wrap");
mock.reject("wrap OnClick");
check(!secureClickPassthrough(failed, { scope: owner, closeAfter: popup }).ok && mock.depth(failed, "OnClick") === 0
    && failed.GetAttribute("frameref-kumi-popup") === undefined, "A wrap failure after mutation unwinds the wrapper and frame ref");
mock.reject("driver visibility");
check(!stateDriver(failed, "visibility", "show", { scope: owner }).ok && mock.driver(failed, "visibility") === undefined
    && !failed.shown, "A partial state driver setup unregisters and restores visibility");

const external = mock.frame("OtherAddon");
const oldScope = owner.fork();
const old = get(secureKeyPress(external, { keyDown: true, scope: oldScope, cleanupScope: owner }));
mock.foreign(external);
mock.combat(true);
get(oldScope.dispose());
mock.combat(false);
const replacement = get(secureKeyPress(external, { keyDown: false, scope: owner }));
regen();
get(old.dispose());
check(mock.depth(external, "OnClick") === 3, "Old scope cleanup does not unwrap a foreign or replacement wrapper");
mock.click(external, "Keybind", false);
check(mock.lastAction(external) === "LeftButton:false", "The stale wrapper beneath the foreign one is inert after replacement");
get(replacement.dispose());
mock.uncover(external);
mock.click(external, "Keybind", false);
check(mock.lastAction(external) === "Keybind:false", "Removing a foreign wrapper cannot reactivate an older Kumi wrapper");

const rejectAt = mock.writes();
check(!secureKeyPress(key, { keyDown: true, attribute: 'name"); global()', scope: owner }).ok
    && !secureActionPaging(popup, { buttons: [a], slotsPerPage: 12, macroCondition: "2", scope: owner }).ok
    && !secureToggle(trigger, trigger, { scope: owner }).ok
    && !secureKeyPress(mock.frame("Inherited", undefined, false, false), { keyDown: true, scope: owner }).ok
    && !secureFlyout(first, { ...flyoutOptions, popup }).ok
    && !secureFlyout(first, { ...flyoutOptions, slots: [slots[0], slots[0]] }).ok
    && !secureOverrideBindings(bindingOwner, [{ key: "Z", button: mock.frame() }], { scope: owner }).ok,
    "Invalid attributes, templates, aliases and native binding names fail validation");
mock.combat("unreadable");
check(!secureKeyPress(key, { keyDown: true, scope: owner }).ok && mock.writes() === rejectAt && mock.eventFrames() === 1,
    "Invalid or locked installations perform no protected writes");
regen();
get(owner.dispose());
