import { secureAttributes, wrapSecureSnippets, secureChildUpdateSnippet, secureSnippet, secureStateSnippet, wrapSecureSnippet, type SecureFrame,
    type SecureFrameHandle, type SecureSnippet } from "@kumi/wow";
import type { FrameStep } from "../../src/frame-scheduler";
import type { Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";

interface Frame extends SecureFrame {
    shown: boolean;
    keys: Record<string, string | undefined>;
    clicks: number;
    lastButton?: string;
}

interface Client {
    frame(this: void, name: string, state?: boolean, parent?: Frame): Frame;
    fire(this: void, frame: Frame, event: string, button?: string, down?: boolean): void;
    state(this: void, frame: Frame, name: string, value: string | number): void;
    driver(this: void, frame: Frame, name: string): string | undefined;
    lockdown(this: void, active: boolean): void;
    regen(this: void): void;
    failWrap(this: void): void;
    writes(this: void): number;
}

declare function loadstring(this: void, source: string): (this: void) => Client;
declare function error(this: void, message: string): never;

const client = loadstring(`
local locked, executing, writes, failWrap, event = false, 0, 0, false, nil
local frames, wraps, methods, handleMethods = {}, {}, {}, {}
local function write()
    assert(not locked or executing > 0, "protected write during lockdown")
    writes = writes + 1
end
function InCombatLockdown() return locked end
function geterrorhandler() return function(problem) error(problem) end end
function CreateFrame()
    assert(not locked)
    event = {}
    function event:SetScript(_, run) self.run = run end
    function event:RegisterEvent() self.listening = true end
    function event:UnregisterEvent() self.listening = false end
    return event
end
local function run(body, args, control, ...)
    assert(not body:find("__TS__", 1, true), body)
    local env = setmetatable({ control = control.handle, type = type }, {
        __index = function(_, key) error("unexpected restricted global " .. key) end,
        __newindex = function(_, key) error("unexpected restricted assignment " .. key) end,
    })
    local fn = setfenv(assert(loadstring("return function(" .. args .. ")\\n" .. body .. "\\nend")), env)()
    executing = executing + 1
    local success, value, message = pcall(fn, ...)
    executing = executing - 1
    if not success then error(value) end
    return value, message
end
function methods:IsProtected() return true, true end
function methods:HasAccessConstraints() return false end
function methods:HasAnyForbiddenAspects() return false end
function methods:GetName() return self.name end
function methods:GetParent() return self.parent end
function methods:HasScript(script) return script ~= "OnAttributeChanged" end
function methods:GetScript(script) return self.scripts[script] end
function methods:GetAttribute(name) return self.attributes[name] end
function methods:SetAttribute(name, value)
    write()
    self.attributes[name] = value
    local changed = self.scripts.OnAttributeChanged
    if changed then changed(self, name, value) end
end
function methods:IsShown() return self.shown end
function methods:Show() write(); self.shown = true end
function methods:Hide() write(); self.shown = false end
function handleMethods:GetAttribute(name) return frames[self]:GetAttribute(name) end
function handleMethods:GetFrameRef(name) return frames[self]:GetAttribute("frameref-" .. name) end
function handleMethods:GetName() return frames[self]:GetName() end
function handleMethods:SetAttribute(name, value)
    assert(name:sub(1, 1) ~= "_")
    frames[self]:SetAttribute(name, value)
end
function handleMethods:Show() frames[self]:Show() end
function handleMethods:Hide() frames[self]:Hide() end
function handleMethods:SetBinding(priority, key, action)
    write()
    assert(priority)
    frames[self].keys[key] = action
end
function handleMethods:ClearBindings() write(); frames[self].keys = {} end
function handleMethods:ChildUpdate(id, message)
    local parent = frames[self]
    for _, child in ipairs(parent.children) do
        local body = child:GetAttribute("_childupdate-" .. id)
        if body then run(body, "self,scriptid,message", parent, child.handle, id, message) end
    end
end
function SecureHandler_StateOnAttributeChanged(frame, attribute, value)
    local state = attribute:match("^state%-(.+)$")
    local body = state and frame:GetAttribute("_onstate-" .. state)
    if body then run(body, "self,stateid,newstate", frame, frame.handle, state, value) end
end
local function frame(name, state, parent)
    local value = setmetatable({
        name = name, parent = parent, attributes = {}, scripts = {}, drivers = {}, keys = {}, children = {}, shown = true, clicks = 0,
    }, { __index = methods })
    value.handle = setmetatable({}, {
        __index = function(_, key) return assert(handleMethods[key], "unexpected restricted method " .. key) end,
    })
    frames[value.handle] = value
    value.scripts.OnClick = function(self, button) self.clicks = self.clicks + 1; self.lastButton = button end
    if state then value.scripts.OnAttributeChanged = SecureHandler_StateOnAttributeChanged end
    if parent then table.insert(parent.children, value) end
    return value
end
function SecureHandlerSetFrameRef(owner, name, reference)
    owner:SetAttribute("frameref-" .. name, assert(reference.handle))
end
function SecureHandlerWrapScript(target, event, control, body, after)
    write()
    local prior = target.scripts[event]
    local wrapped = function(self, button, down)
        local args = event == "OnClick" and "self,button,down" or "self"
        local result, message = run(body, args, control, self.handle, button, down)
        if result == false then return end
        if result and event == "OnClick" then button = tostring(result) end
        if prior then prior(self, button, down) end
        if after and message ~= nil then run(after, "self,message,button,down", control, self.handle, message, button, down) end
    end
    wraps[wrapped] = { prior = prior, body = body, after = after, control = control }
    target.scripts[event] = wrapped
    if failWrap then failWrap = false; error("failed after native wrap") end
end
function SecureHandlerUnwrapScript(target, event)
    write()
    local old = assert(wraps[target.scripts[event]], "expected owned native wrap")
    target.scripts[event] = old.prior
    return old.control, old.body, old.after
end
function RegisterStateDriver(frame, state, macro)
    write()
    frame.drivers[state] = macro
    frame:SetAttribute("state-" .. state, tonumber(macro) or macro)
end
function UnregisterStateDriver(frame, state) write(); frame.drivers[state] = nil end
return {
    frame = frame,
    fire = function(frame, script, ...) if frame.scripts[script] then frame.scripts[script](frame, ...) end end,
    state = function(frame, state, value)
        assert(frame.drivers[state])
        executing = executing + 1
        frame:SetAttribute("state-" .. state, value)
        executing = executing - 1
    end,
    driver = function(frame, state) return frame.drivers[state] end,
    lockdown = function(active) locked = active end,
    regen = function() locked = false; if event and event.listening then event.run() end end,
    failWrap = function() failWrap = true end,
    writes = function() return writes end,
}
`)();

function check(condition: unknown, reason: string) {
    if (!condition) error(reason);
}

function result<Value>(value: Result<Value>): Value {
    if (!value.ok) error(value.reason);
    return value.value;
}

let step: FrameStep | undefined;
const runtime = createRuntime(() => () => {}, failure => error(failure.reason), undefined, {
    driver: { start(run) {
        step = run;
        return () => { if (step === run) step = undefined; };
    } },
});
const owner = runtime.scope();
const scope = owner.fork();
const options = { scope, cleanupScope: owner };
const control = client.frame("Control", true);
const first = client.frame("First");
const second = client.frame("Second");
const target = client.frame("Target");

const enter = secureSnippet((self, control) => {
    const previous = control.GetAttribute<SecureFrameHandle>("hover");
    if (previous !== undefined && previous !== self) previous.ClearBindings();
    control.SetAttribute("hover", self);
    self.SetBinding(true, "SHIFT-X", "JUMP");
    const frame = control.GetFrameRef("target");
    if (frame !== undefined) frame.Hide();
}, { event: "OnEnter", refs: { target } });
const firstEntered = result(wrapSecureSnippet(first, control, enter, options));
const secondEntered = result(wrapSecureSnippet(second, control, enter, options));
check(result(wrapSecureSnippet(first, control, enter, options)) === firstEntered, "Identical compiled installs share their wrapper");

const click = secureSnippet((self, button, down) => {
    if (down) return false;
    self.SetAttribute("before-click", button);
    if (button === "MiddleButton") return;
    if (button === "LeftButton") return [undefined, false];
    return ["LeftButton", true];
});
const post = secureSnippet((self, message, button, down, control) => {
    self.SetAttribute("post-message", message);
    self.SetAttribute("post-button", button);
    self.SetAttribute("post-down", down);
    const frame = control.GetFrameRef("target");
    if (frame !== undefined) frame.Show();
}, { event: "PostClick", refs: { target } });
const clickInstalled = result(wrapSecureSnippet(first, control, click, { ...options, after: post }));

const child = client.frame("Child", false, control);
const childBody = secureSnippet((self, scriptid, message, control) => {
    self.SetAttribute("received", message);
    self.SetAttribute("script", scriptid);
    const frame = control.GetFrameRef("target");
    if (frame !== undefined) frame.SetAttribute("last-update", message);
}, { event: "childUpdate", refs: { target } });
const childInstalled = result(secureChildUpdateSnippet(child, control, "update", childBody, options));
const state = secureSnippet((self, stateid, newstate, control) => {
    self.SetAttribute("which-state", stateid);
    control.ChildUpdate("update", newstate);
}, { event: "state" });
const stateInstalled = result(secureStateSnippet(control, "mode", "1", state, options));
check(control.GetAttribute("which-state") === "mode" && child.GetAttribute("received") === 1
    && child.GetAttribute("script") === "update" && target.GetAttribute("last-update") === 1,
    "Compiled state and child bodies receive canonical event names and the header's static refs");

client.lockdown(true);
client.fire(first, "OnEnter");
check(first.keys["SHIFT-X"] === "JUMP" && !target.shown, "OnEnter uses its controlled ref and binds the hovered handle");
client.fire(second, "OnEnter");
check(first.keys["SHIFT-X"] === undefined && second.keys["SHIFT-X"] === "JUMP",
    "A handle stored in an attribute can release the previous hover binding");
client.fire(first, "OnClick", "RightButton", true);
check(first.clicks === 0 && first.GetAttribute("post-message") === undefined && !target.shown, "A false pre-body suppresses click and post");
client.fire(first, "OnClick", "MiddleButton", false);
check(first.clicks === 1 && !target.shown, "A nil message does not run the post body");
client.fire(first, "OnClick", "LeftButton", false);
check(first.GetAttribute("post-message") === false && target.shown, "A false message still runs the post body");
client.fire(first, "OnClick", "RightButton", false);
check(first.clicks === 3 && first.lastButton === "LeftButton" && first.GetAttribute("post-message") === true
    && first.GetAttribute("post-button") === "LeftButton" && first.GetAttribute("post-down") === false,
    "Native click replacement is passed to the original and post handlers");
client.state(control, "mode", 2);
check(child.GetAttribute("received") === 2 && target.GetAttribute("last-update") === 2, "Client-driven state updates can run in combat");
const beforeDispose = client.writes();
result(firstEntered.dispose());
result(clickInstalled.dispose());
result(secondEntered.dispose());
result(childInstalled.dispose());
result(stateInstalled.dispose());
check(client.writes() === beforeDispose && client.driver(control, "mode") === "1", "Combat release waits for the owning protected queue");
client.regen();
const regen = step;
if (regen !== undefined) regen();
check(control.GetAttribute("frameref-target") === undefined && client.driver(control, "mode") === undefined
    && control.GetAttribute("_onstate-mode") === undefined && child.GetAttribute("_childupdate-update") === undefined,
    "Regen releases the shared ref only after all consumers, plus state and child registration");
client.fire(first, "OnClick", "Unwrapped", false);
check(first.lastButton === "Unwrapped", "Releasing the snippet restores the original native click");

// The compiler rejects indirect marker calls, so model a descriptor that was never compiled.
const untransformed = {} as unknown as SecureSnippet<"OnClick">;
const absent = client.writes();
const rejected = wrapSecureSnippet(first, control, untransformed, options);
check(!rejected.ok && rejected.reason.includes("must be compiled") && client.writes() === absent,
    "An untransformed callback cannot be installed or executed");
check(!wrapSecureSnippet(first, control, state as unknown as SecureSnippet<"OnClick">, options).ok,
    "The installer checks its descriptor's event before touching the frame");
client.failWrap();
check(!wrapSecureSnippet(first, control, click, { ...options, after: post }).ok && control.GetAttribute("frameref-target") === undefined,
    "Setup failure after native wrapping releases linked refs and restores the script");
client.fire(first, "OnClick", "Rollback", false);
check(first.lastButton === "Rollback", "A failed transaction leaves the original script callable");

const retained = result(wrapSecureSnippet(first, control, enter, options));
const different = secureSnippet((self, control) => {
    const frame = control.GetFrameRef("target");
    if (frame !== undefined) frame.Show();
}, { event: "OnHide", refs: { target: second } });
check(!wrapSecureSnippet(second, control, different, options).ok && control.GetAttribute("frameref-target") !== undefined,
    "A conflicting frame ref does not replace the active installation");
result(retained.dispose());
check(control.GetAttribute("frameref-target") === undefined, "The final owner releases the reference");
const leave = secureSnippet((self) => {
    self.SetAttribute("exited", true);
}, { event: "OnLeave" });
const other = result(wrapSecureSnippet(first, control, leave, options));
check(!wrapSecureSnippets(first, control, [enter, leave], options).ok, "An occupied second script rejects the group");
check(control.GetAttribute("frameref-target") === undefined, "The first wrapper released its ref on rollback");
client.fire(first, "OnLeave");
check(first.GetAttribute("exited") === true, "The other owner survived rollback");
result(other.dispose());
const group = result(wrapSecureSnippets(first, control, [enter, leave], options));
const chord = result(secureAttributes(first, [
    { name: "shift-type1", value: "spell" },
    { name: "shift-spell1", value: 123 },
], options));
check(!secureAttributes(first, [
    { name: "shift-checkselfcast1", value: false },
    { name: "shift-spell1", value: 345 },
], options).ok && first.GetAttribute("shift-checkselfcast1") === undefined, "Chord collision restores earlier writes");
first.SetAttribute("shift-spell1", "Healing Wave");
client.lockdown(true);
const beforeCleanup = client.writes();
result(group.dispose());
result(chord.dispose());
check(client.writes() === beforeCleanup, "Combined release waits during lockdown");
client.regen();
const cleanupStep = step;
if (cleanupStep !== undefined) cleanupStep();
check(control.GetAttribute("frameref-target") === undefined && first.GetAttribute("shift-type1") === undefined
    && first.GetAttribute("shift-spell1") === "Healing Wave", "Cleanup keeps later edits by a different owner");
result(owner.dispose());
