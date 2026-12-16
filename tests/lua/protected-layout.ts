import { createModuleContainer } from "../../src/module";
import { Module, ModuleType } from "@kumi/core";
import type { FrameStep } from "../../src/frame-scheduler";
import { installModuleUi, type ModuleReplacement, type ViewComponent } from "../../src/module-ui";
import type { OwnedReadonlyArray } from "../../src/owned-collections";
import { withReactiveScope } from "../../src/reactive-scope";
import { fail, ok, type Result } from "../../src/result";
import { createRuntime, type RuntimeScope } from "../../src/runtime";
import type { Job } from "../../src/scheduler";
import { mountModuleReplacements } from "../../wow/module-replacements";
import { createProtectedLayoutUpdate } from "../../wow/protected-layout";

declare function loadstring(this: void, code: string): (this: void) => CombatMock;
declare function error(this: void, message: string): never;

interface CombatMock {
    set(this: void, active: boolean): void;
    obscure(this: void): void;
    setUnexpected(this: void): void;
    regen(this: void): void;
    listening(this: void): boolean;
    frames(this: void): number;
    rejectRegistration(this: void): void;
    failOpaque(this: void): never;
}

const combat = loadstring([
    "local active, frame, frames, rejectRegistration = false, nil, 0, false",
    "local opaque = setmetatable({}, { __tostring = function() error('opaque error was stringified') end })",
    "function InCombatLockdown() return active end",
    "function issecretvalue(value) return value == opaque end",
    "function geterrorhandler() return function(problem) error(problem) end end",
    "function CreateFrame(kind, name, parent, template)",
    "    assert(kind == 'Frame' and name == nil and parent == nil and template == nil)",
    "    frames = frames + 1",
    "    frame = {}",
    "    function frame:SetScript(script, handler) assert(script == 'OnEvent'); self.script = handler end",
    "    function frame:RegisterEvent(event)",
    "        assert(event == 'PLAYER_REGEN_ENABLED' and not self.registered)",
    "        if rejectRegistration then rejectRegistration = false; error(opaque) end",
    "        self.registered = true",
    "    end",
    "    function frame:UnregisterEvent(event)",
    "        assert(event == 'PLAYER_REGEN_ENABLED' and self.registered)",
    "        self.registered = false",
    "    end",
    "    return frame",
    "end",
    "return { set = function(value) active = value end,",
    "    obscure = function() active = opaque end, setUnexpected = function() active = 0 end,",
    "    regen = function() if frame and frame.registered then frame.script(frame, 'PLAYER_REGEN_ENABLED') end end,",
    "    listening = function() return frame and frame.registered == true or false end,",
    "    frames = function() return frames end,",
    "    rejectRegistration = function() rejectRegistration = true end,",
    "    failOpaque = function() error(opaque) end }",
].join("\n"))();

function check(condition: unknown, message: string) {
    if (!condition) error(message);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

const failures: string[] = [];
let step: FrameStep | undefined;
const runtime = createRuntime(() => () => {}, failure => failures.push(failure.reason), undefined, {
    maxJobs: 1,
    driver: { start(run) {
        step = run;
        return () => { if (step === run) step = undefined; };
    } },
});

function frame() {
    const run = step;
    if (run && run() === undefined && step === run) step = undefined;
}

const owner = runtime.scope();
function update(commit: Job, scope: RuntimeScope = owner) {
    return value(createProtectedLayoutUpdate(commit, { scope }));
}

check(!createProtectedLayoutUpdate(() => {}).ok, "Component setup or an explicit scope is required");
const widths: number[] = [];
let width = 80;
const layout = value(withReactiveScope(owner, () => value(createProtectedLayoutUpdate(() => {
    widths.push(width);
}))));
value(layout.request());
check(widths[0] === 80 && combat.frames() === 0 && step === undefined,
    "An unlocked request commits synchronously and keeps the event frame lazy");

value(createProtectedLayoutUpdate(() => {}, { scope: owner, prewarm: true }));
value(createProtectedLayoutUpdate(() => {}, { scope: owner, prewarm: true }));
check(combat.frames() === 1 && !combat.listening(), "Prewarm shares one allocated frame and leaves its event inactive");

combat.set(true);
combat.rejectRegistration();
const unavailable = layout.request();
check(!unavailable.ok && unavailable.reason === "Could not listen for the end of combat",
    "Registration failure reports a readable reason for an opaque exception");
for (let request = 1; request <= 100; request++) {
    width = request;
    value(layout.request());
}
check(widths.length === 1 && combat.frames() === 1 && combat.listening() && step === undefined,
    "Combat requests share one native listener and do not start frame polling");
let health = 0;
runtime.frameJobs.queue("health", () => { health++; });
frame();
check(health === 1 && widths.length === 1 && step === undefined, "Combat-safe frame work continues");

combat.set(false);
let ahead = 0;
runtime.frameJobs.queue("ahead", () => { ahead++; }, { lane: "user" });
combat.regen();
check(widths.length === 1 && step !== undefined && !combat.listening(), "Regen submits layout on the frame budget");
frame();
check(ahead === 1 && widths.length === 1, "Normal-lane layout waits behind input and respects the frame limit");
combat.set(true);
frame();
check(widths.length === 1 && combat.listening() && step === undefined, "Lockdown is checked again at commit time");

combat.set(false);
combat.regen();
width = 105;
value(layout.request());
frame();
check(widths.length === 2 && widths[1] === 105 && step === undefined, "A newer unlocked request bypasses and cancels the older job");

width = 106;
combat.obscure();
value(layout.request());
check(combat.listening() && step === undefined && widths.length === 2,
    "Unreadable lockdown state waits without running the commit");
combat.setUnexpected();
combat.regen();
frame();
check(combat.listening() && step === undefined && widths.length === 2,
    "Non-boolean lockdown state reparks released work");
combat.set(false);
combat.regen();
frame();
check(widths[2] === 106 && !combat.listening() && step === undefined,
    "A readable false releases the latest work");

const firstOwner = runtime.scope();
const secondOwner = runtime.scope();
const first = update(() => error("Disposed waiter ran"), firstOwner);
const second = update(() => error("Disposed job ran"), secondOwner);
combat.set(true);
value(first.request());
value(second.request());
value(firstOwner.dispose());
check(combat.listening() && !first.request().ok, "Disposal leaves another owner's request listening");
combat.set(false);
combat.regen();
check(step !== undefined, "The remaining owner has queued work");
value(secondOwner.dispose());
check(step === undefined && !combat.listening(), "Disposal cancels work already released to the budget");

const lastOwner = runtime.scope();
const last = update(() => error("Cancelled waiter ran"), lastOwner);
combat.set(true);
value(last.request());
value(lastOwner.dispose());
check(!combat.listening() && step === undefined && combat.frames() === 1,
    "Disposing the last combat waiter unregisters the shared frame");

let attempts = 0;
const broken = update(() => {
    attempts++;
    if (attempts === 1) combat.failOpaque();
    if (attempts === 2) return fail("Failed layout");
});
let healthy = 0;
const sibling = update(() => { healthy++; });
value(broken.request());
value(sibling.request());
combat.set(false);
combat.regen();
frame();
frame();
check(failures[0] === "Protected layout update failed" && healthy === 1, "One failed commit leaves the sibling runnable");
const retry = broken.request();
check(!retry.ok && retry.reason === "Failed layout", "Explicit failures propagate to immediate callers");
value(broken.request());
check(attempts === 3 && failures.length === 1, "A later explicit request can retry the latest state");

combat.set(true);
let reentrantRuns = 0;
const reentrant = update((): void => {
    reentrantRuns++;
    if (reentrantRuns !== 1) return;
    value(reentrant.request());
    value(reentrant.request());
    check(reentrantRuns === 1, "A request during commit does not enter the callback recursively");
});
value(reentrant.request());
combat.set(false);
combat.regen();
frame();
check(reentrantRuns === 1 && step !== undefined, "New work survives cleanup of a running job under the same key");
frame();
check(reentrantRuns === 2 && step === undefined, "Reentrant requests coalesce into one later turn");
value(owner.dispose());

let takeover: string[] = [];
let mountFails = false;
let disableFails = false;
let restoreFails = false;

const ReplacementView: ViewComponent = () => error("The fixture mounts a mock view");
function disablePlayer(this: void) { takeover.push("hide player"); }
function restorePlayer(this: void) { takeover.push("restore player"); }
function disableTarget(this: void) {
    takeover.push("hide target");
    if (disableFails) return fail("disable failed");
}
function restoreTarget(this: void) {
    takeover.push("restore target");
    if (restoreFails) return fail("restore failed");
}

const replacementMetadata = {
    id: "tests/replacement",
    feature: true,
    providers: [],
    exports: {},
    views: [ReplacementView],
    replaces: [
        { disable: disablePlayer, restore: restorePlayer },
        { disable: disableTarget, restore: restoreTarget },
    ],
} as const;

@Module(replacementMetadata)
class ReplacementModule extends ModuleType<typeof replacementMetadata> {}

const modulesScope = runtime.scope();
const modules = createModuleContainer(undefined, { forkScope: modulesScope.fork });
installModuleUi((id, ui, scope) => mountModuleReplacements(runtime, scope, id,
    ui.replaces as OwnedReadonlyArray<ModuleReplacement>, mounted => {
        takeover.push("mount");
        value(mounted.onDispose(() => { takeover.push("unmount"); }));
        return mountFails ? fail("mount failed") : ok(undefined);
    }));

function setReplacement(enabled: boolean) {
    return modules.setFeatureEnabled(ReplacementModule, enabled);
}

value(modules.resolve(ReplacementModule));
check(takeover.length === 0, "Resolving an inactive feature leaves stock frames untouched");

combat.set(true);
value(setReplacement(true));
value(setReplacement(false));
check(takeover.length === 0 && !combat.listening(), "Disabling a pending takeover cancels it without mounting");

mountFails = true;
value(setReplacement(true));
combat.set(false);
combat.regen();
frame();
check(takeover.join(",") === "mount,unmount" && failures[failures.length - 1] === "mount failed",
    "A deferred mount failure rolls back the feature without disabling a stock frame");
mountFails = false;
disableFails = true;
takeover = [];
check(!setReplacement(true).ok && takeover.join(",") === "mount,hide player,hide target,restore target,restore player,unmount",
    "A retry after deferred failure remounts and restores partially applied adapters in reverse order");

disableFails = false;
value(setReplacement(true));
takeover = [];
combat.set(true);
value(setReplacement(false));
check(takeover.length === 0, "In combat, keep the replacement mounted until stock frames can be restored");
combat.set(false);
combat.regen();
restoreFails = true;
frame();
check(takeover.join(",") === "restore target,restore player", "A failed restore keeps the replacement up and lets other adapters restore");
restoreFails = false;
value(setReplacement(true));
check(takeover.join(",") === "restore target,restore player,restore target,unmount,mount,hide player,hide target",
    "A new enable retries only pending restores before taking over again");
takeover = [];
combat.set(true);
value(setReplacement(false));
combat.set(false);
combat.regen();
value(setReplacement(true));
check(takeover.join(",") === "restore target,restore player,unmount,mount,hide player,hide target",
    "A new takeover settles the pending restore before the scheduled frame runs");
value(modulesScope.dispose());
installModuleUi(undefined);
