import type { LuaMultiReturn } from "@kumi/wow-generated";
import { withReactiveScope } from "../../src/reactive-scope";
import type { Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import type { Cancel } from "../../src/scheduler";
import type { Frame, FrameMap } from "../../wow/frames";
import { hookScript, hookSecureMethod } from "../../wow/native-hooks";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, code: string): (this: void) => void;

type FixtureMode = "normal" | "protected" | "unreadable" | "forbidden" | "partial";
type FixtureFrame = Frame & {
    Emit(this: object, script: string, ...args: unknown[]): void;
    Installs(this: object): LuaMultiReturn<[scripts: number, methods: number]>;
    OriginalCalls(this: object): number;
    KeyCount(this: object): number;
    Probe(this: object, flag: object, hole?: string, later?: number, trailing?: string):
        LuaMultiReturn<[value: string, hole: undefined, final: number]>;
};

declare function makeHookFrame(this: void, mode?: FixtureMode, install?: (this: void) => void): FixtureFrame;
declare function changeLockdown(this: void, state?: boolean): void;
declare function secureHookAvailable(this: void, available: boolean): void;
declare function problemsReported(this: void): number;
declare function checkProbeArgs(this: void, ...args: unknown[]): void;
declare function watchForCollection(this: void, frame: Frame): void;
declare function watchedFrames(this: void): number;
declare const secretPayload: object;

loadstring(`
    local lockdown, reports = false, 0
    secretPayload = {}
    function issecretvalue(value) return value == secretPayload end
    function InCombatLockdown() return lockdown end
    function changeLockdown(value) lockdown = value end

    function geterrorhandler()
        return function(reason)
            if string.find(reason, "listener failed", 1, true) then reports = reports + 1 end
            error("error reporter failed")
        end
    end
    function problemsReported() return reports end
    function checkProbeArgs(...)
        local first, second, third, fourth = ...
        assert(select("#", ...) == 4 and first == secretPayload and second == nil and third == 9 and fourth == nil)
    end

    local function postHook(frame, name, callback) frame:InstallSecure(name, callback) end
    function secureHookAvailable(available) hooksecurefunc = available and postHook or nil end
    secureHookAvailable(true)

    local watched = setmetatable({}, { __mode = "k" })
    function watchForCollection(frame) watched[frame] = true end
    local function count(table)
        local size = 0
        for _ in pairs(table) do size = size + 1 end
        return size
    end
    function watchedFrames()
        collectgarbage("collect")
        collectgarbage("collect")
        return count(watched)
    end

    function makeHookFrame(mode, install)
        local establishedScripts, establishedMethods = {}, {}
        local scriptInstalls, methodInstalls, original = 0, 0, 0
        return setmetatable({}, { __index = {
            IsForbidden = function() return mode == "forbidden" end,
            IsProtected = function()
                if mode == "unreadable" then return secretPayload end
                return mode == "protected", false
            end,
            HasScript = function(_, script) return script ~= "OnMouseWheel" end,
            HookScript = function(_, script, callback)
                scriptInstalls = scriptInstalls + 1
                establishedScripts[script] = callback
                if install then install() end
                if mode == "partial" then
                    error(setmetatable({}, { __tostring = function() error("opaque native error") end }))
                end
            end,
            InstallSecure = function(_, method, callback)
                methodInstalls = methodInstalls + 1
                establishedMethods[method] = callback
            end,
            Emit = function(self, script, ...)
                original = original + 1
                local post = establishedScripts[script]
                if post then post(self, ...) end
            end,
            Probe = function(self, ...)
                original = original + 1
                local post = establishedMethods.Probe
                if post then post(self, ...) end
                return "native", nil, 17
            end,
            Installs = function() return scriptInstalls, methodInstalls end,
            OriginalCalls = function() return original end,
            KeyCount = function(self) return count(self) end,
        } })
    end
`)();

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

const runtime = createRuntime(() => () => {}, undefined, protect);
const frame = makeHookFrame();
const scope = runtime.scope();
const fired: string[] = [];
let canceledListener: Cancel | undefined;
let append = true;

check(!hookScript(frame, "OnEnter", () => {}).ok, "an absent scope fails before native install");
const implicit = withReactiveScope(scope, () => hookScript(frame, "OnEnter", (self, motion) => {
    check(self === frame && motion && self.OriginalCalls() > 0, "explicit script self and motion after native script");
    fired.push("first");
    if (!append) return;
    append = false;
    canceledListener?.();
    value(hookScript(frame, "OnEnter", () => { fired.push("late"); }, scope));
}));
value(value(implicit));
canceledListener = value(hookScript(frame, "OnEnter", () => { fired.push("canceled"); }, scope));
value(hookScript(frame, "OnEnter", () => { error("listener failed"); }, scope));
value(hookScript(frame, "OnEnter", () => { fired.push("last"); }, scope));

frame.Emit("OnEnter", true);
check(fired.join(",") === "first,last", "addition waits, removal skips, failure and reporting do not break dispatch");
frame.Emit("OnEnter", true);
check(fired.join(",") === "first,last,first,last,late" && problemsReported() === 2, "registration order and error reporting");
scope.dispose();
canceledListener();
frame.Emit("OnEnter", true);
check(!hookScript(frame, "OnEnter", () => {}, scope).ok && fired.length === 5, "closed scopes do not deliver or register");

watchedFrames();
const setup = runtime.scope();
const explicit = runtime.scope();
const installed = withReactiveScope(setup, () => hookScript(frame, "OnEnter", () => { fired.push("explicit"); }, explicit));
const stop = value(value(installed));
setup.dispose();
frame.Emit("OnEnter", true);
check(fired.length === 6 && fired[5] === "explicit", "explicit scope wins and remount reuses dispatcher");
stop();
stop();
explicit.dispose();
frame.Emit("OnEnter", true);
const [scriptInstalls] = frame.Installs();
check(fired.length === 6 && scriptInstalls === 1 && frame.KeyCount() === 0, "cancel is idempotent and installs no frame fields");

const ticks = makeHookFrame();
const tickOwner = runtime.scope();
const updates: string[] = [];
value(hookScript(ticks, "OnUpdate", (self, elapsed) => {
    updates.push("first:" + elapsed);
    if (elapsed === 1) {
        value(hookScript(self, "OnUpdate", (_, nested) => { updates.push("added:" + nested); }, tickOwner));
        self.Emit("OnUpdate", 2);
    }
}, tickOwner));
ticks.Emit("OnUpdate", 1);
check(updates.join(",") === "first:1,first:2,added:2", "a sole listener's addition joins the nested event only");
tickOwner.dispose();

const input = makeHookFrame() as FixtureFrame & FrameMap["EditBox"];
const inputOwner = runtime.scope();
let focusEvents = 0;
value(hookScript(input, "OnEditFocusGained", self => {
    if (self === input) focusEvents++;
}, inputOwner));
input.Emit("OnEditFocusGained");
inputOwner.dispose();
input.Emit("OnEditFocusGained");
check(focusEvents === 1, "an edit box focus hook runs until its owner scope closes");

const methodOwner = runtime.scope();
let methodCalls = 0;
value(hookSecureMethod(frame, "Probe", (self, ...args) => {
    check(self === frame && self.OriginalCalls() === 6, "secure receiver is explicit and original ran first");
    checkProbeArgs(...args);
    methodCalls++;
    return "ignored";
}, methodOwner));
const [returned, hole, trailing] = frame.Probe(secretPayload, undefined, 9, undefined);
check(returned === "native" && hole === undefined && trailing === 17 && methodCalls === 1,
    "Lua varargs, including nil and opaque payloads, and native return tuple are preserved");
methodOwner.dispose();
frame.Probe(secretPayload);
const [, methodInstalls] = frame.Installs();
check(methodCalls === 1 && methodInstalls === 1 && frame.KeyCount() === 0, "secure observer stops and adds no frame fields");

const owner = runtime.scope();
const blocked = makeHookFrame("protected");
changeLockdown(true);
const inCombat = hookScript(blocked, "OnShow", () => {}, owner);
check(!inCombat.ok && inCombat.reason.includes("retry out of combat") && blocked.Installs()[0] === 0, "protected first install refused");
value(hookScript(makeHookFrame(), "OnShow", () => {}, owner));
changeLockdown(false);
let shown = 0;
const show = () => { shown++; };
value(hookScript(blocked, "OnShow", show, owner));
changeLockdown(true);
value(hookScript(blocked, "OnShow", show, owner));
check(shown === 0 && blocked.Installs()[0] === 1, "bookkeeping works in combat without synthetic visibility");
blocked.Emit("OnShow");
check(shown === 2, "native visibility event reaches both listeners");
changeLockdown(undefined);
check(!hookScript(blocked, "OnHide", () => {}, owner).ok, "unreadable lockdown is rejected before install");
changeLockdown(false);
check(!hookScript(makeHookFrame("unreadable"), "OnHide", () => {}, owner).ok, "unreadable protection is rejected");
check(!hookScript(makeHookFrame("forbidden"), "OnHide", () => {}, owner).ok, "forbidden frames are rejected");
check(!hookScript(secretPayload as Frame, "OnHide", () => {}, owner).ok, "secret frames are rejected");
check(!hookScript(frame, "OnMouseWheel", () => {}, owner).ok, "unsupported scripts are rejected");
check(!hookSecureMethod(frame, "SetAlpha", () => {}, owner).ok, "missing receiver methods are rejected");
secureHookAvailable(false);
check(!hookSecureMethod(makeHookFrame(), "Probe", () => {}, owner).ok, "missing hooksecurefunc is rejected");
secureHookAvailable(true);
owner.dispose();
check(shown === 2, "scope disposal sends no synthetic visibility event");

const closingScope = runtime.scope();
const closingFrame = makeHookFrame("normal", () => { closingScope.dispose(); });
let prematureDeliveries = 0;
check(!hookScript(closingFrame, "OnHide", () => { prematureDeliveries++; }, closingScope).ok,
    "scope can close during native installation");
closingFrame.Emit("OnHide");
const replacement = runtime.scope();
value(hookScript(closingFrame, "OnHide", () => {}, replacement));
check(prematureDeliveries === 0 && closingFrame.Installs()[0] === 1, "disposed listener never delivers and native hook is reused");
replacement.dispose();

const partial = makeHookFrame("partial");
const retry = runtime.scope();
let partialDeliveries = 0;
function tryPartial() {
    const captured = makeHookFrame();
    watchForCollection(captured);
    return hookScript(partial, "OnHide", () => { captured.OriginalCalls(); partialDeliveries++; }, retry);
}
check(!tryPartial().ok, "native install failure rolls back listener");
partial.Emit("OnHide");
check(watchedFrames() === 0, "failed install releases the listener and its scope cleanup");
check(!hookScript(partial, "OnHide", () => {}, retry).ok && partial.Installs()[0] === 1 && partialDeliveries === 0,
    "partial install remains unavailable without installing again");

function releaseFrame() {
    const abandoned = makeHookFrame();
    const owned = runtime.scope();
    value(hookScript(abandoned, "OnShow", () => { abandoned.OriginalCalls(); }, owned));
    watchForCollection(abandoned);
}
releaseFrame();
check(watchedFrames() === 0, "an abandoned frame can collect even if an active listener captures it");

print("native-hooks: ok");
