import { startAddon as startManaged } from "../../wow/addon";
import { useFrameJob, useNextTick } from "../../src/frame-job";
import { installSubscriptions, startActivity, useActivity } from "../../src/activity";
import { currentScope } from "../../src/reactive-scope";
import { createModuleContainer, defineModule, moduleScope } from "../../src/module";
import { serviceToken } from "../../src/providers";
import { ref } from "../../src/reactivity";
import type { Failure, Result } from "../../src/result";
import type { Runtime, RuntimeScope } from "../../src/runtime";
import { createEventDispatcher, type EventDispatcherFrame } from "../../wow/event-dispatcher";
import { moduleEvents } from "../../wow/module-events";
import { protect } from "../../wow/protect";
import { addonRuntime, startAddon } from "../../wow/start-addon";
import type { WoWEvent } from "../../wow/contract";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, script: string): (this: void) => void;
declare function makeEventFrame(this: void): EventDispatcherFrame;
declare function emit(this: void, event: WoWEvent, initialLogin?: boolean, reloadingUi?: boolean): void;
declare function listening(this: void, event: WoWEvent): number;
declare function markLoggedIn(this: void): void;

loadstring(`
    local frames, loggedIn = {}, false
    function IsLoggedIn() return loggedIn end
    function GetTime() return 0 end
    function markLoggedIn() loggedIn = true end
    function makeEventFrame()
        local events = {}
        local frame = { events = events }
        function frame:RegisterEvent(event) events[event] = true; return true end
        function frame:IsEventRegistered(event) return events[event] == true end
        function frame:UnregisterEvent(event) events[event] = nil; return true end
        function frame:SetScript(script, handler) self[script] = handler end
        frames[#frames + 1] = frame
        return frame
    end
    function CreateFrame(kind) return makeEventFrame() end
    function emit(event, ...)
        for _, frame in ipairs(frames) do
            if frame.events[event] then frame:OnEvent(event, ...) end
        end
    end
    function listening(event)
        local count = 0
        for _, frame in ipairs(frames) do
            if frame.events[event] then count = count + 1 end
        end
        return count
    end
`)();

function expect(condition: boolean, message: string) { if (!condition) error(message); }
function value<T>(result: Result<T> | undefined): T {
    if (result === undefined) return error("Expected addon activation");
    if (!result.ok) return error(result.reason);
    return result.value;
}

const Counter = serviceToken<{ serial: number }>("early counter");
const Session = serviceToken<{ counter: { serial: number }; runtime: Runtime; scope: RuntimeScope }>("session");
let counters = 0;
let activations = 0;
let disposals = 0;
let reject = false;
const Early = defineModule({
    id: "tests/start-addon/early",
    providers: [{ provide: Counter, useFactory: () => ({ serial: ++counters }), inject: [] }],
    exports: { counter: Counter },
});
const AppModule = defineModule({
    id: "tests/start-addon/app",
    imports: [Early],
    providers: [{
        provide: Session,
        inject: [Counter, addonRuntime, moduleScope],
        useFactory: (counter: { serial: number }, runtime: Runtime, scope: RuntimeScope) => {
            activations++;
            value(scope.onDispose(() => { disposals++; }));
            if (reject) error("Root activation rejected");
            return { counter, runtime, scope };
        },
    }],
    exports: { session: Session },
});

const first = value(startAddon(AppModule));
const other = value(startAddon(AppModule));
const canceled = value(startAddon(AppModule));
expect(first.activation.value === undefined && activations === 0, "Default phase waits for login");
expect(listening("PLAYER_LOGIN") === 3, "Addons listen independently");
value(canceled.dispose());
expect(listening("PLAYER_LOGIN") === 2, "Disposing before login detaches the listener");
emit("PLAYER_LOGIN");
emit("PLAYER_LOGIN");
const left = value(first.activation.value).session;
const right = value(other.activation.value).session;
expect(activations === 2 && canceled.activation.value === undefined, "Each live addon activates once");
expect(listening("PLAYER_LOGIN") === 0, "Login listeners detach after the first delivery");
expect(first.modules !== other.modules && first.runtime !== other.runtime && left.counter !== right.counter,
    "Starts using the same descriptor own isolated application state");
expect(first.runtime === left.runtime && first.runtime.frameJobs === left.runtime.frameJobs,
    "Providers use the startup runtime and its frame scheduler");
value(first.dispose());
expect(!left.scope.isActive() && right.scope.isActive() && disposals === 1, "Disposal is isolated");
value(other.dispose());

let borrowedScope: RuntimeScope | undefined;
const borrowed = createModuleContainer(protect, { forkScope: () => borrowedScope?.fork() });
const events = createEventDispatcher(makeEventFrame);
borrowed.bind(moduleEvents, events);
const counter = value(borrowed.resolve(Early)).counter;
const immediate = value(startAddon(AppModule, {
    phase: "immediate",
    modules: borrowed,
    prepare: context => { borrowedScope = context.scope; },
}));
expect(immediate.modules === borrowed && immediate.events === events && value(borrowed.resolve(moduleEvents)) === events,
    "Immediate startup retains the early container and its dispatcher");
expect(value(immediate.activation.value).session.counter === counter, "Early providers keep their identity");
expect(!startAddon(AppModule, { modules: borrowed }).ok, "A container cannot start a second runtime");
value(immediate.dispose());

reject = true;
const problems: Failure[] = [];
const failed = value(startAddon(AppModule, { onError: failure => { problems.push(failure); } }));
emit("PLAYER_LOGIN");
const result = failed.activation.value;
expect(result?.ok === false && result.reason.includes("Root activation rejected"), "Deferred activation exposes its failure");
expect(problems.length === 1 && problems[0] === result, "Deferred failure is reported once");
expect(!failed.scope.isActive() && disposals === 4 && listening("PLAYER_REGEN_ENABLED") === 0,
    "Failed activation releases the attempted scope and native subscriptions");
reject = false;
// The addon's listeners run after SDK activation on the same event delivery.
const paint = value(startAddon(AppModule, { driver: {
    nowMs: () => 0, start: () => () => {},
}, frameLimits: { maxJobs: 1 } }));
const signal = ref(0);
let painted = 0;
let ticks = 0;
let normal = 0;
let idle = 0;
value(paint.scope.watch(() => signal.value, value => { painted = value; }));
value(paint.events.on(paint.scope, "PLAYER_LOGIN", () => {
    signal.value = 1;
    paint.scope.nextTick(() => { ticks++; });
    paint.runtime.frameJobs.queue("normal", () => { normal++; return true; });
    paint.runtime.frameJobs.queue("idle", () => { idle++; }, { lane: "idle" });
}));
value(paint.events.on(paint.scope, "PLAYER_ENTERING_WORLD", () => { signal.value++; }));
emit("PLAYER_LOGIN");
expect(painted === 1 && ticks === 0 && normal === 0 && idle === 0, "Login paints without stealing the next frame");
emit("PLAYER_ENTERING_WORLD", false, true);
expect(painted === 2 && ticks === 0 && normal === 0 && idle === 0, "First world delivery paints immediately");
emit("PLAYER_ENTERING_WORLD", false, false);
expect(painted === 2, "Ordinary zone changes stay asynchronous");
paint.runtime.frameJobs.step();
expect(painted + ticks + normal + idle === 3, "The original frame limit still applies");
paint.runtime.frameJobs.step(true);
expect(painted === 3 && ticks === 1 && normal > 0 && idle === 1, "Deferred work remains queued");
paint.runtime.frameJobs.cancel("normal");
value(paint.dispose());

const delayed = value(startAddon(AppModule, { driver: { nowMs: () => 0, start: () => () => {} } }));
emit("PLAYER_LOGIN");
emit("PLAYER_ENTERING_WORLD", true, false);
value(delayed.scope.watch(() => signal.value, value => { painted = value; }));
value(delayed.events.on(delayed.scope, "PLAYER_ENTERING_WORLD", () => { signal.value++; }));
emit("PLAYER_ENTERING_WORLD", false, false);
expect(painted === 3, "Subscribing late does not turn a transfer into startup");
delayed.runtime.frameJobs.step();
expect(painted === 4, "A transfer still updates on the normal driver");
let subscribed = 0;
const rejected = installSubscriptions(delayed.scope, owner => {
    subscribed++;
    owner.onDispose(() => { subscribed--; });
    return { ok: false, reason: "Second hook unavailable" };
});
expect(!rejected.ok && subscribed === 0, "A rejected second hook releases the first");
const key = ref("a");
let live = "", progress = "", activityTicks = 0;
const changing = value(startActivity(delayed.scope, () => {
    const enqueue = useNextTick(() => { activityTicks++; });
    value(useActivity(() => key.value, next => {
        expect(live === "", "Release the previous subscription before changing keys");
        live = next;
        currentScope()?.onDispose(() => { live = ""; });
        const job = useFrameJob(() => {
            progress += next;
            expect(job.remainingMs() >= 0, "Work sees its own deadline");
        });
        job.schedule();
        job.schedule();
    }));
    enqueue();
    enqueue();
}));
key.value = "b";
delayed.runtime.frameJobs.step(true);
expect(live === "b" && progress === "" && activityTicks === 1, "The old catalog is cancelled before dispatch");
// Work scheduled by this reactive turn becomes eligible on the following pass.
delayed.runtime.frameJobs.step(true);
expect(live === "b" && progress === "b" && activityTicks === 1, "Only the latest catalog runs once");
value(changing.dispose());
key.value = "c";
delayed.runtime.frameJobs.step(true);
expect(live === "" && progress === "b", "Disposal stops subscriptions and scheduled work");
value(delayed.dispose());
let prepared = 0, readyCount = 0, cleaned = 0;
const managed = value(startManaged(Early, {
    prepare: ({ scope }) => {
        prepared++;
        const subscription = value(startActivity(scope, () => {
            const owner = currentScope();
            if (!owner || owner === scope) return error("Expected a child lifetime");
            value(owner.onDispose(() => { cleaned++; }));
            return 42;
        }));
        expect(subscription.value === 42, "Setup returns its result");
        value(subscription.dispose());
        value(subscription.dispose());
        const failed = startActivity(scope, () => {
            currentScope()?.onDispose(() => { cleaned++; });
            error("Setup rejected");
        });
        expect(!failed.ok && cleaned === 2, "Failed setup and early release clean up once");
        const group = scope.fork();
        value(startActivity(group, () => currentScope()?.onDispose(() => { cleaned++; })));
        value(group.dispose());
        expect(cleaned === 3 && !startActivity(group, () => 1).ok, "Parent release owns the remaining activities");
    },
    onReady: ({ features }, phase) => {
        if (phase === "login" && value(features.resolve(Early)).counter.serial > 0) readyCount++;
    },
}));
expect(prepared === 1 && readyCount === 0 && managed.activation.value === undefined, "Preparation precedes login");
emit("PLAYER_LOGIN");
emit("PLAYER_LOGIN");
expect(readyCount === 1 && managed.activation.value?.ok === true, "Login activates the managed addon once");
markLoggedIn();
let lateReady = false;
value(startManaged(Early, { onReady: (_context, phase) => { lateReady = phase === "immediate"; } }));
expect(lateReady, "Late loads are ready immediately");
const late = value(startAddon(AppModule));
expect(late.activation.value?.ok === true && listening("PLAYER_LOGIN") === 0, "Load on demand starts after login");
value(late.dispose());
print("addon startup ok")
