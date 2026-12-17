import { createRuntime } from "../../src/runtime";
import { createFrameJob, type FrameStep } from "@kumi/core";
import {
    createCastClock,
    hookScript,
    renderUnitHealthText,
    type Frame,
    type FontString,
    type StatusBar,
    type UnitHealthTextOptions,
    type UnitCast,
} from "@kumi/wow";
import { readCssColor } from "../../wow/css-color";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function collectgarbage(this: void, action: "collect" | "stop" | "restart" | "count"): number;
declare const testView: Frame;
declare const testText: FontString;
declare const testBar: StatusBar;
declare const testCast: UnitCast;
declare function tick(this: void): void;
declare function emitHook(this: void): void;
declare function liveTick(this: void): boolean;
declare function hookCount(this: void): number;
declare function checkDuration(this: void): void;

loadstring(`
    local secret, group, hooks, count = {}, {}, {}, 0
    function issecretvalue(v) return v == secret end
    function InCombatLockdown() return false end
    local function no() return false end
    local function yes() return true end
    local function noop() end
    testView = { IsForbidden=no, IsProtected=no, IsVisible=yes, HasScript=yes,
        HookScript=function(self,name,run) hooks[name]=run; count=count+1 end,
        CreateAnimationGroup=function() return group end }
    group.CreateAnimation=function() return {SetDuration=noop} end
    group.SetLooping=noop
    group.SetScript=function(self,k,fn) self[k]=fn end
    group.IsPlaying=no; group.Play=noop; group.Stop=noop
    function tick() group.OnLoop() end
    function liveTick() return group.OnLoop ~= nil end
    function emitHook() hooks.OnUpdate(testView,0.1) end
    function hookCount() return count end
    CurveConstants={ ScaleTo100=1 }
    function UnitHealth() return secret end
    function AbbreviateNumbers(n) assert(n==secret); return secret end
    function UnitHealthPercent() return secret end
    local formatted
    testText={SetText=function(self,n) assert(n==secret or n=="") end,
        SetFormattedText=function(self,fmt,n) formatted=n end}
    testBar={SetTimerDuration=noop,SetValue=noop,SetMinMaxValues=noop}
    local duration={GetRemainingDuration=function() return 7 end}
    testCast={unit="player", channel=false, duration=duration}
    local fresh={GetRemainingDuration=function() return secret end}
    function UnitCastingDuration() return fresh end
    function checkDuration() assert(formatted==secret) end
`)();

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

function noGarbage(label: string, run: (this: void) => void) {
    for (let i = 0; i < 10; i++) run();
    collectgarbage("collect");
    collectgarbage("stop");
    const start = collectgarbage("count");
    for (let i = 0; i < 512; i++) run();
    const kb = collectgarbage("count") - start;
    collectgarbage("restart");
    check(kb === 0, label + " allocated KiB " + kb);
}

const runtime = createRuntime(() => () => {});
let advance: FrameStep | undefined;
const recurring = createRuntime(() => () => {}, undefined, undefined, {
    driver: {
        start: (step) => {
            advance = step;
            return () => {
                advance = undefined;
            };
        },
        nowMs: () => 1,
        keepAliveMs: 500,
    },
}).scope();
let frames = 0;
const repeated = createFrameJob(recurring, () => {
    frames++;
});
if (!repeated.ok) error(repeated.reason);
const schedule = repeated.value.schedule;
noGarbage("repeated frame job", () => {
    schedule();
    advance?.();
});
check(frames === 522, "A retained entry runs every requested frame");
recurring.dispose();
const scope = runtime.scope();
const health: UnitHealthTextOptions = { unit: "player", primary: testText, secondary: testText, mode: "both" };
noGarbage("health", () => {
    check(renderUnitHealthText(health).ok, "native health paint");
});
loadstring('function UnitHealth() error("offline") end')();
check(!renderUnitHealthText(health).ok, "A failed health call stays a failure");
const clock = createCastClock({ view: testView, bar: testBar, text: testText, scope });
check(clock.start(testCast), "native cast started");
clock.play();
noGarbage("cast", tick);
checkDuration();
clock.dispose();
check(!liveTick() && !clock.start(testCast), "Disposal clears the timer and prevents restart");
const second = createCastClock({ view: testView, bar: testBar, text: testText, scope });
check(second.start(testCast) && hookCount() === 2, "A second clock reuses the view hooks");
second.play();
let events = 0;
const count = () => {
    events++;
};
check(
    hookScript(testView, "OnUpdate", count, scope).ok && hookScript(testView, "OnUpdate", count, scope).ok,
    "shared hook",
);
noGarbage("hooks", emitHook);
check(events === 1044, "Both hooks delivered");
let calls = 0;
const job = createFrameJob(
    scope,
    () => {
        calls++;
    },
    { lane: "user" },
);
if (!job.ok) error(job.reason);
job.value.schedule();
job.value.schedule();
check(job.value.queued() === "user", "Queued once");
scope.scheduler.frames.step(true);
job.value.schedule();
job.value.cancel();
scope.scheduler.frames.step(true);
check(calls === 1, "Cancel pending work without losing the handle");
job.value.schedule();
scope.dispose();
job.value.schedule();
scope.scheduler.frames.step(true);
noGarbage("inactive hooks", emitHook);
check(
    !liveTick() && calls === 1 && events === 1044 && !createFrameJob(scope, count).ok,
    "Shutdown releases all subscriptions",
);
check(
    readCssColor("#AABBCC80")?.[3] === 128 / 255 &&
        readCssColor("AABBCC80") === undefined &&
        readCssColor("aabbcc")?.[3] === 1 &&
        readCssColor("#AABBCCgg") === undefined,
    "Preserve CSS color syntax",
);
