import { withReactiveScope } from "../../src/reactive-scope";
import type { Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { clock } from "../../wow/clock";
import type { Frame } from "../../wow/frames";
import { reveal } from "../../wow/native";
import { protect } from "../../wow/protect";
import { createSpecialWindowProxy } from "../../wow/special-window";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, code: string): (this: void) => void;
declare function tick(this: void): void;
declare function pendingTimers(this: void): number;
declare function newHost(this: void): Frame;
declare function addForeign(this: void, name: string, hide?: (this: void) => void): Frame;
declare function proxyFrame(this: void): Frame;
declare function proxyName(this: void): string;
declare function roster(this: void): string;
declare function closeSpecials(this: void): void;
declare function inheritedHide(this: void): void;
declare function unreadableHide(this: void): void;
declare function failShow(this: void): void;
declare function failInstall(this: void): void;
declare function mismatchNextFrame(this: void): void;
declare function setParentState(this: void, state: "protected" | "forbidden"): void;
declare function failTimer(this: void): void;
declare function reportCount(this: void): number;
declare function lastReportOpaque(this: void): boolean;
declare function replaceName(this: void): void;
declare function replaceList(this: void): void;
declare function occupyNextName(this: void, prefix: string, inList: boolean): string;
declare function removeProxyRow(this: void): void;
declare function duplicateProxyRow(this: void): void;
declare function makeListSparse(this: void): void;
declare function assertDetached(this: void): void;
declare function watchOwner(this: void, owner: object): void;
declare function ownerCollected(this: void): boolean;

loadstring(`
    local queue, names, reports, parent, newest, nextShow, nextInstall, nextTimer, nextMismatch
    local opaque = setmetatable({}, { __tostring = function() error("opaque error was stringified") end })
    local watched = setmetatable({}, { __mode = "k" })
    function issecretvalue(value) return value == opaque end
    function geterrorhandler() return function(message) reports[#reports + 1] = message end end
    function reportCount() return #reports end
    function lastReportOpaque() return reports[#reports] == opaque end
    function watchOwner(owner) watched[owner] = true end
    function ownerCollected()
        collectgarbage("collect")
        collectgarbage("collect")
        return next(watched) == nil
    end

    C_Timer = {}
    function C_Timer.NewTimer(delay, callback)
        assert(delay == 0)
        if nextTimer then nextTimer = nil; error(opaque) end
        local timer = { callback = callback }
        function timer:Cancel() self.cancelled = true end
        queue[#queue + 1] = timer
        return timer
    end
    function pendingTimers()
        local count = 0
        for _, timer in ipairs(queue) do if not timer.cancelled then count = count + 1 end end
        return count
    end
    function tick()
        local jobs = queue
        queue = {}
        -- Native cancellation is normally enough. Deliver cancelled timers too to exercise generation guards.
        for _, timer in ipairs(jobs) do timer.callback(timer) end
    end

    local function newFrame(name, frameParent)
        local frame = { name = name, parent = frameParent, shown = true }
        function frame:GetName() return self.name end
        function frame:IsForbidden() return self.forbidden == true end
        function frame:IsProtected() return self.protected == true, false end
        function frame:IsShown() if self.unreadable then return opaque end; return self.shown end
        function frame:Show()
            if self.parent and nextShow then
                nextShow = nil
                self.shown = true
                error(opaque)
            end
            self.shown = true
        end
        function frame:Hide()
            if not self.shown then return end
            self.shown = false
            if self.onHide then self.onHide(self) end
        end
        function frame:SetScript(kind, callback)
            assert(kind == "OnHide")
            self.onHide = callback
            if callback and nextInstall then nextInstall = nil; error(opaque) end
        end
        return frame
    end

    function newHost()
        if names then for _, name in ipairs(names) do _G[name] = nil end end
        UISpecialFrames = {}
        queue, names, reports = {}, {}, {}
        parent, newest = newFrame(), nil
        return parent
    end
    function CreateFrame(kind, name, frameParent, template)
        assert(kind == "Frame" and frameParent == parent and template == nil and _G[name] == nil)
        newest = newFrame(name, frameParent)
        if nextMismatch then
            nextMismatch = nil
            _G[name] = newFrame(name)
        else
            _G[name] = newest
        end
        names[#names + 1] = name
        return newest
    end
    function addForeign(name, hide)
        local frame = newFrame(name)
        frame.onHide = hide
        UISpecialFrames[#UISpecialFrames + 1] = name
        _G[name] = frame
        names[#names + 1] = name
        return frame
    end
    function proxyFrame() return assert(newest) end
    function proxyName() return newest.name end
    function assertDetached() assert(not newest.shown and newest.onHide == nil) end
    function roster() return table.concat(UISpecialFrames, ",") end
    function closeSpecials()
        local list = UISpecialFrames
        local before = roster()
        for _, name in pairs(list) do
            local frame = _G[name]
            if frame and frame:IsShown() then frame:Hide() end
            assert(UISpecialFrames == list and roster() == before, "roster changed during live pairs")
        end
    end
    function inheritedHide()
        assert(newest.shown)
        if newest.onHide then newest.onHide(newest) end
    end
    function unreadableHide()
        newest.unreadable = true
        newest:Hide()
        newest.unreadable = nil
    end
    function failShow() nextShow = true end
    function failInstall() nextInstall = true end
    function mismatchNextFrame() nextMismatch = true end
    function setParentState(state)
        parent.protected = state == "protected"
        parent.forbidden = state == "forbidden"
    end
    function failTimer() nextTimer = true end
    function replaceName() _G[newest.name] = newFrame(newest.name) end
    function replaceList() UISpecialFrames = { "Replacement", newest.name } end
    function occupyNextName(prefix, inList)
        local serial = tonumber(newest.name:match("_(%d+)$")) + 1
        local name = prefix .. "_" .. serial
        if inList then UISpecialFrames[#UISpecialFrames + 1] = name else _G[name] = newFrame(name) end
        names[#names + 1] = name
        return name
    end
    function duplicateProxyRow() UISpecialFrames[#UISpecialFrames + 1] = newest.name end
    function removeProxyRow()
        for key, name in pairs(UISpecialFrames) do
            if name == newest.name then table.remove(UISpecialFrames, key); return end
        end
    end
    function makeListSparse()
        assert(UISpecialFrames[1] == "First" and UISpecialFrames[2] == newest.name)
        UISpecialFrames[2], UISpecialFrames[17] = nil, newest.name
        UISpecialFrames[19] = "ForeignSparse"
        local list = UISpecialFrames
        C_Timer.NewTimer(0, function()
            C_Timer.NewTimer(0, function()
                assert(list[1] == "First" and list[2] == nil and list[17] == nil and list[19] == "ForeignSparse")
            end)
        end)
    end
`)();

const runtime = createRuntime(clock, undefined, protect);

function check(condition: boolean | undefined, message: string) {
    if (!condition) error(message);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

{
    const parent = newHost();
    const owner = runtime.scope();
    const first = addForeign("First");
    const proxy = value(value(withReactiveScope(owner, () => createSpecialWindowProxy(parent, "Fixture"))));
    const frame = proxyFrame();
    const stack = ["outer", "middle", "top"];
    const closed: string[] = [];
    function sync() {
        const entry = stack[stack.length - 1];
        value(proxy.setCloseHandler(entry === undefined ? undefined : () => {
            check(stack.pop() === entry, "the selected action must still be the top");
            closed.push(entry);
            sync();
            check(!reveal(frame.IsShown()), "rebinding in OnHide must leave the frame hidden");
            if (entry === "middle") {
                stack.push("reopened");
                sync();
                closeSpecials();
                check(closed.length === 2, "a nested native pass cannot close the new top");
            }
        }));
    }
    sync();
    check(roster() === "First" && !reveal(frame.IsShown()) && pendingTimers() === 1, "append and first arming are deferred");
    tick();
    const last = addForeign("Last");
    const fullRoster = "First," + proxyName() + ",Last";
    check(roster() === fullRoster && reveal(frame.IsShown()), "one append and first arming");
    inheritedHide();
    check(closed.length === 0 && reveal(frame.IsShown()), "parent hiding must preserve the close handler");
    unreadableHide();
    check(closed.length === 0, "unreadable state cannot deliver a close");
    sync();
    closeSpecials();
    check(closed.join(",") === "top" && roster() === fullRoster, "one manager close in the first pass");
    check(!reveal(first.IsShown()) && !reveal(last.IsShown()), "both foreign windows close during a live pairs traversal");
    tick();
    closeSpecials();
    check(closed.join(",") === "top,middle" && pendingTimers() === 1, "reentrant changes share a single rearm timer");
    tick();
    closeSpecials();
    check(closed.join(",") === "top,middle,reopened", "rearm uses the latest handler");
    value(proxy.setCloseHandler());
    check(pendingTimers() === 0 && !reveal(frame.IsShown()), "disabling cancels pending rearm");
    tick();
    check(!reveal(frame.IsShown()), "cancelled generation cannot arm");
    sync();
    tick();
    value(proxy.setCloseHandler());
    check(closed.length === 3 && !reveal(frame.IsShown()), "programmatic hide does not close");
    sync();
    check(reveal(frame.IsShown()) && roster() === fullRoster, "ordinary arming reuses the same single row");
    owner.dispose();
    assertDetached();
    check(roster() === fullRoster && pendingTimers() === 1, "disposal defers physical removal");
    value(proxy.cancel());
    tick();
    check(roster() === "First,Last" && pendingTimers() === 0, "cleanup preserves foreign density and order");
    check(!proxy.setCloseHandler(() => {}).ok, "disposed owner cannot arm");
}

{
    const parent = newHost();
    const owner = runtime.scope();
    let calls = 0;
    const proxy = value(createSpecialWindowProxy(parent, "OwnHide", owner));
    value(proxy.setCloseHandler(() => {
        ++calls;
        value(proxy.setCloseHandler(() => { ++calls; }));
        owner.dispose();
        closeSpecials();
    }));
    tick();
    const original = roster();
    closeSpecials();
    check(calls === 1 && roster() === original && pendingTimers() === 1, "dispose during own hide defers removal");
    tick();
    check(roster() === "" && calls === 1, "disposed rearm cannot resurrect the row");
    assertDetached();
}

{
    const parent = newHost();
    const owner = runtime.scope();
    const proxy = value(createSpecialWindowProxy(parent, "ForeignHide", owner));
    const foreign = addForeign("ForeignCancel", () => value(proxy.cancel()));
    tick();
    closeSpecials();
    check(!reveal(foreign.IsShown()) && roster() === "ForeignCancel," + proxyName(), "foreign hide cannot mutate live roster");
    tick();
    check(roster() === "ForeignCancel", "foreign row survives cancellation");
    assertDetached();
    owner.dispose();
}

{
    const parent = newHost();
    const owner = runtime.scope();
    addForeign("CreateDuringClose", () => {
        const proxy = value(createSpecialWindowProxy(parent, "CancelledEarly", owner));
        value(proxy.setCloseHandler(() => error("cancelled initial arming fired")));
        value(proxy.cancel());
    });
    closeSpecials();
    check(roster() === "CreateDuringClose" && pendingTimers() === 0, "cancel before initial append");
    tick();
    check(roster() === "CreateDuringClose", "cancelled initial timer cannot append");
    assertDetached();

    const existing = occupyNextName("GlobalCollision", false);
    check(!createSpecialWindowProxy(parent, "GlobalCollision", owner).ok && proxyName() !== existing, "never replace existing global");

    owner.dispose();
}

{
    const parent = newHost();
    const owner = runtime.scope();
    const proxy = value(createSpecialWindowProxy(parent, "ListCollisionSeed", owner));
    value(proxy.cancel());
    const listed = occupyNextName("ListCollision", true);
    check(!createSpecialWindowProxy(parent, "ListCollision", owner).ok && roster() === listed, "never create a listed name");
    owner.dispose();
}

{
    const parent = newHost();
    const owner = runtime.scope();
    mismatchNextFrame();
    check(!createSpecialWindowProxy(parent, "IdentityMismatch", owner).ok, "frame identity must be confirmed");
    const unconfirmed = proxyFrame();
    check(reveal(unconfirmed.IsShown()) === true && pendingTimers() === 0, "unconfirmed frame stays untouched");
    setParentState("protected");
    check(!createSpecialWindowProxy(parent, "ProtectedParent", owner).ok, "protected parent must be rejected");
    setParentState("forbidden");
    check(!createSpecialWindowProxy(parent, "ForbiddenParent", owner).ok, "inaccessible parent must be rejected");
    check(proxyFrame() === unconfirmed && roster() === "" && pendingTimers() === 0, "parent refusal precedes native creation");
    owner.dispose();
}

{
    const parent = newHost();
    const owner = runtime.scope();
    check(!createSpecialWindowProxy(parent, "MissingScope").ok, "setup requires an active owner");
    failInstall();
    check(!createSpecialWindowProxy(parent, "Install", owner).ok, "partially installed script is rolled back");
    assertDetached();
    check(reportCount() === 1 && lastReportOpaque(), "script error goes to the native handler unchanged");
    failTimer();
    check(!createSpecialWindowProxy(parent, "Timer", owner).ok, "initial timer error returns failure");
    assertDetached();

    const proxy = value(createSpecialWindowProxy(parent, "Show", owner));
    value(proxy.setCloseHandler(() => error("failed arming must not deliver")));
    failShow();
    tick();
    assertDetached();
    check(lastReportOpaque() && !proxy.setCloseHandler().ok, "deferred failure retires the proxy and reports opaque error");
    tick();
    check(roster() === "", "partially armed row is cleaned up");
    owner.dispose();
}

{
    const parent = newHost();
    const owner = runtime.scope();
    const proxy = value(createSpecialWindowProxy(parent, "CloseFailure", owner));
    value(proxy.setCloseHandler(() => {
        value(proxy.setCloseHandler(() => {}));
        failTimer();
        error("close failed");
    }));
    tick();
    closeSpecials();
    check(reportCount() === 1 && !reveal(proxyFrame().IsShown()), "callback failure stays in the native error boundary");
    tick();
    closeSpecials();
    const result = proxy.setCloseHandler(() => {});
    check(!result.ok && lastReportOpaque(), "rearm scheduling error retires the handle");
    tick();
    check(roster() === "", "failed rearm cleans its registration");
    owner.dispose();
}

{
    const parent = newHost();
    const owner = runtime.scope();
    const proxy = value(createSpecialWindowProxy(parent, "ChangedName", owner));
    tick();
    value(proxy.cancel());
    replaceName();
    const original = roster();
    tick();
    check(roster() === original && reportCount() === 1, "cleanup respects replacement global identity");
    owner.dispose();
}

{
    const parent = newHost();
    const owner = runtime.scope();
    const proxy = value(createSpecialWindowProxy(parent, "ChangedList", owner));
    tick();
    value(proxy.cancel());
    replaceList();
    const replacement = roster();
    tick();
    check(roster() === replacement && reportCount() === 1, "cleanup respects replacement list");
    owner.dispose();
}

{
    const parent = newHost();
    const owner = runtime.scope();
    const proxy = value(createSpecialWindowProxy(parent, "Duplicate", owner));
    tick();
    addForeign("Between");
    duplicateProxyRow();
    const ambiguous = roster();
    check(!proxy.setCloseHandler(() => {}).ok, "duplicate names make registration ambiguous");
    assertDetached();
    tick();
    check(roster() === ambiguous && reportCount() === 1, "cleanup preserves ambiguous and foreign rows");
    owner.dispose();
}

{
    const parent = newHost();
    const owner = runtime.scope();
    addForeign("First");
    const proxy = value(createSpecialWindowProxy(parent, "SparseList", owner));
    tick();
    makeListSparse();
    value(proxy.cancel());
    tick();
    tick();
    check(reportCount() === 0, "sparse removal leaves unrelated sparse keys untouched");
    owner.dispose();
}

{
    const parent = newHost();
    function createAndDispose() {
        const owner = runtime.scope();
        watchOwner(owner);
        const proxy = value(createSpecialWindowProxy(parent, "AlreadyRemoved", owner));
        value(proxy.setCloseHandler(() => { owner.isActive(); }));
        tick();
        removeProxyRow();
        owner.dispose();
    }
    createAndDispose();
    check(pendingTimers() === 1 && ownerCollected(), "deferred cleanup does not retain owner or its callback");
    tick();
    check(roster() === "" && reportCount() === 0, "external removal is already clean");
}

print("special-window live pairs, scoped arming, errors and deferred cleanup: ok");
