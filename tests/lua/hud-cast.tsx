import { createRuntime } from "../../src/runtime";
import { computed, withReactiveScope } from "../../src/reactive-scope";
import { createElement, ref, type UIElement } from "@kumi/core";
import { CastBar, useCastBar } from "kumi/ui";
import { installAppUi } from "../../wow/app-ui";
import { createEvents } from "../../wow/events";
import type { FontString, StatusBar, Texture } from "../../wow/frames";
import { protect } from "../../wow/protect";
import { createUnitCastController } from "../../wow/unit-cast-bar";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function listen(this: void, event: string, handler?: unknown): void;
declare const bar: StatusBar,
    resultBar: StatusBar,
    latency: StatusBar,
    label: FontString,
    time: FontString,
    icon: Texture;

loadstring(`
Enum = { StatusBarInterpolation = { Immediate = 0 }, StatusBarTimerDirection = { ElapsedTime = 1, RemainingTime = 2 } }
local handlers = {}
function listen(event, run)
    assert(not run or not handlers[event], event)
    handlers[event] = run
end
function emit(suffix, id, ...)
    local event = "UNIT_SPELLCAST_"..suffix
    handlers[event](event, "player", "Cast-"..id, 123, ...)
end
function plate(event, unit, ...) handlers[event](event, unit, ...) end
function empty() return next(handlers) == nil end
C_Timer = { NewTimer = function(seconds, run)
    assert(seconds == 1.3 and not feedback)
    feedback = run
    return { Cancel = function() feedback = nil end }
end }
now, last, native = 2, 3000, true
function InCombatLockdown() return false end
function issecretvalue(value) return false end
function GetTime() return now end
function GetNetStats() return 0,0,20,100 end
function UnitCastingInfo(unit)
    assert(unit == "player")
    if mode == "cast" then return "Heal",nil,456,first or 1000,last,false,"Cast-"..id,false,123,id end
end
function UnitChannelInfo()
    if mode == "channel" or mode == "empower" then
        return "Beam",nil,457,1000,last,false,false,123,mode == "empower",mode == "empower" and 3 or 0,id
    end
end
duration = { GetRemainingDuration = function() return last/1000-now end }
function UnitCastingDuration() if native and mode == "cast" then return duration end end
function UnitChannelDuration() if native and mode and mode ~= "cast" then return duration end end
function UnitEmpoweredChannelDuration(unit, hold) assert(hold) return charged end
function GetUnitEmpowerHoldAtMaxTime() return 500 end
charged = { GetRemainingDuration = function() return last/1000+0.5-now end }
function CreateFrame() error("Unexpected helper frame") end
function meter()
    return {
        SetScript = function(self, script, run) self[script] = run end,
        HookScript = function(self, script, run) self[script] = run end,
        HasScript = function() return true end, IsVisible = function() return true end,
        IsForbidden = function() return false end, IsProtected = function() return false end,
        SetMinMaxValues = function(self, lo, hi) self.lo, self.hi = lo, hi end,
        SetValue = function(self, v) self.value, self.timer = v, nil end,
        alpha = 1,
        SetAlpha = function(self, v) assert(self ~= bar, "Progress opacity belongs to the view") self.alpha = v end,
        SetReverseFill = function(self, v) self.reverse = v end,
        SetTimerDuration = function(self, d, i, dir) self.timer, self.dir, self.snapped = d, dir, false end,
        SetToTargetValue = function(self)
            assert(self.timer)
            self.snapped = true
        end,
        fraction = function(self)
            if not self.timer then return self.value end
            local total = (last - (first or 1000))/1000 + (self.timer == charged and 0.5 or 0)
            local remaining = self.timer:GetRemainingDuration()/total
            return self.dir == 2 and remaining or 1 - remaining
        end,
        CreateAnimationGroup = function(self)
            assert(not group or (not group.playing and not group.OnLoop))
            group = {
                SetLooping = function() end,
                CreateAnimation = function() return { SetDuration = function(_, s) assert(s == 0.1) end } end,
                SetScript = self.SetScript, IsPlaying = function(g) return g.playing end,
                Play = function(g) g.playing = true end, Stop = function(g) g.playing = false end,
            }
            return group
        end
    }
end
bar, resultBar, latency = meter(), meter(), meter()
label = { SetText = function(self, s) self.s = s end }
time = { SetText = label.SetText, SetFormattedText = function(self, fmt, n) self.s = string.format(fmt,n) end }
icon = { SetTexture = function(self, v) self.asset = v end }
`)();

const runtime = createRuntime(
    () => () => {},
    (failure) => error(failure.reason),
    protect,
);
const scope = runtime.scope();
installAppUi(
    runtime,
    scope,
    createEvents((_, event, handler, options) => {
        if (event === "UNIT_SPELLCAST_START" && options?.unit !== "player") error("Missing unit filter");
        listen(event, handler);
        return () => listen(event);
    }),
    {} as Parameters<typeof installAppUi>[3],
);
function flush() {
    runtime.frameJobs.step(true);
    runtime.frameJobs.step(true);
}
const showTime = ref(false);
const enabled = ref(true);
const mounted = withReactiveScope(scope, () => {
    const cast = useCastBar("player", { showTime: () => showTime.value, enabled: () => enabled.value });
    const fill: UIElement = <CastBar.Progress cast={cast} className="fill" />;
    const hold: UIElement = <CastBar.Result cast={cast} />;
    const band: UIElement = <CastBar.Latency cast={cast} />;
    const name: UIElement = <CastBar.Name cast={cast} />;
    const remaining: UIElement = <CastBar.Time cast={cast} />;
    const spell: UIElement = <CastBar.Icon cast={cast} />;
    return { cast, fill, hold, band, name, remaining, spell };
});
if (!mounted.ok) error(mounted.reason);
const { cast, fill, hold, band, name, remaining, spell } = mounted.value;
if (
    fill.kind !== "statusbar" ||
    hold.kind !== "statusbar" ||
    band.kind !== "statusbar" ||
    name.kind !== "text" ||
    remaining.kind !== "text" ||
    spell.kind !== "texture"
)
    error("Only native parts");
fill.props.ref?.(bar);
hold.props.ref?.(resultBar);
band.props.ref?.(latency);
name.props.ref?.(label);
remaining.props.ref?.(time);
spell.props.ref?.(icon);
flush();
loadstring('mode,id = "cast",1 emit("START",1,1)')();
flush();
if (!cast.shown.value || cast.latencyFraction.value !== 0.05) error("Player latency from world ping");
loadstring(
    'assert(label.s == "Heal" and icon.asset == 456 and bar.timer == duration and bar.dir == 1 and latency.reverse and not group and not bar.OnUpdate)',
)();
showTime.value = true;
flush();
loadstring('assert(group.playing and time.s == "1.0") last = 3500 emit("DELAYED",1,1)')();
flush();
loadstring('assert(time.s == "1.5")')();
// Switching to a compact layout can drop Progress while keeping the label mounted.
fill.props.ref?.(undefined);
loadstring(
    'assert(not bar.timer and not group.playing and not group.OnLoop and time.s == "", "Detached timer left stale text")',
)();
remaining.props.ref?.(undefined);
loadstring('time.s = "previous cast"')();
remaining.props.ref?.(time);
loadstring('assert(time.s == "", "A recycled label must stay empty until Progress returns")')();
fill.props.ref?.(bar);
loadstring('assert(group.playing and time.s == "1.5") mode = nil emit("STOP",1,1) emit("INTERRUPTED",1,nil,1)')();
flush();
loadstring(
    'assert(feedback and not group.playing and not bar.timer and bar.value == 0 and time.s == "" and label.s == "Interrupted" and resultBar.alpha == 1 and resultBar.value == 0.4)',
)();
// Restart the same spell before the interruption fade finishes.
loadstring(`
now,first,last,mode,id = 2.1,2100,3600,"cast",11
duration = { GetRemainingDuration = function() return last/1000-now end }
emit("START",11,11)
`)();
flush();
loadstring(`
assert(not feedback and group.playing and bar.timer == duration and bar.alpha == 1 and label.s == "Heal" and time.s == "1.5")
assert(bar.snapped and bar:fraction() == 0)
assert(resultBar.alpha == 0 and resultBar.lo == 0 and resultBar.hi == 1 and resultBar.value == 0, "Previous interruption fill survived restart")
now = 3
group:OnLoop()
assert(time.s == "0.6" and math.abs(bar:fraction() - 0.6) < 0.001)
mode = nil
emit("INTERRUPTED",11,nil,11)
`)();
flush();
loadstring("assert(feedback and resultBar.alpha == 1 and resultBar.value == 0.6)")();
loadstring('now,first,last,mode,id = 2,nil,3500,"channel",2 emit("CHANNEL_START",2,2) emit("STOP",11,11)')();
flush();
loadstring(
    'assert(not feedback and bar.timer == duration and bar.dir == 2 and not latency.reverse and label.s == "Beam" and resultBar.alpha == 0)',
)();
loadstring('mode,id = "empower",3 emit("CHANNEL_STOP",2,nil,2) emit("EMPOWER_START",3,3)')();
flush();
loadstring('assert(bar.timer == charged and bar.dir == 1 and time.s == "2.0")')();
enabled.value = false;
flush();
loadstring(
    'assert(not bar.timer and not group.playing and label.s == "" and not icon.asset) mode,native,id = "channel",false,4',
)();
enabled.value = true;
flush();
loadstring(
    "assert(bar.OnUpdate and bar.value == 0.6) bar:OnHide() assert(not bar.OnUpdate) bar:OnShow() now = 3.5 bar:OnUpdate()",
)();
flush();
if (cast.shown.value) error("Fallback did not expire");
loadstring('assert(not bar.OnUpdate) now,mode,id = 2,"cast",5 emit("START",5,5)')();
flush();
loadstring('mode = nil emit("INTERRUPTED",5,nil,5)')();
flush();
loadstring("assert(feedback)")();
scope.dispose();
loadstring("assert(empty() and not feedback and not bar.OnUpdate and not group.OnLoop and resultBar.value == 0)")();
const plates = runtime.scope();
installAppUi(
    runtime,
    plates,
    createEvents((_, event, handler) => {
        listen(event, handler);
        return () => listen(event);
    }),
    {} as Parameters<typeof installAppUi>[3],
);
const onlyResult = withReactiveScope(plates, () => {
    const source = useCastBar("nameplate1");
    const result: UIElement = <CastBar.Result cast={source} />;
    return { source, result };
});
if (!onlyResult.ok) error(onlyResult.reason);
const { source, result } = onlyResult.value;
if (result.kind !== "statusbar") error("Expected native feedback bar");
result.props.ref?.(resultBar);
flush();
loadstring(`
function UnitCastingInfo(unit)
    if mode and unit == "nameplate1" then return "Bolt",nil,456,1000,3000,false,"Cast-6",false,123,6 end
end
mode = "cast"
plate("NAME_PLATE_UNIT_ADDED","nameplate1")
`)();
flush();
if (!source.shown.value) error("Existing cast on appearing plate");
loadstring('plate("NAME_PLATE_UNIT_REMOVED","nameplate2") assert(resultBar.alpha == 0)')();
flush();
if (!source.shown.value) error("Unrelated plate removed");
loadstring('mode = nil plate("UNIT_SPELLCAST_INTERRUPTED","nameplate1","Cast-6",123,nil,6)')();
flush();
loadstring(
    'assert(feedback and resultBar.alpha == 1 and resultBar.value == 0.5) plate("NAME_PLATE_UNIT_REMOVED","nameplate1")',
)();
flush();
loadstring("assert(not feedback and resultBar.alpha == 0 and resultBar.value == 0)")();
if (source.shown.value) error("Removed plate retained its cast");
plates.dispose();
const noOwner = protect(() => createUnitCastController(undefined, () => "nameplate1"));
if (noOwner.ok || !noOwner.reason.includes("requires an active scope"))
    error("A controller outside setup must require an explicit owner");
const pool = runtime.scope();
const inherited = withReactiveScope(pool, () => createUnitCastController(undefined, () => "nameplate1"));
if (!inherited.ok) error(inherited.reason);
const controller = inherited.value;
const currentDisplay = () => controller.display.value;
loadstring('mode = "cast"')();
controller.seed();
flush();
if (currentDisplay()?.kind !== "timed") error("Pool owner should schedule the initial reading");
loadstring("mode = nil")();
controller.stop({ barID: 6 });
controller.stop({ barID: 6 }, true);
flush();
if (currentDisplay()?.tone !== "interrupted") error("Pool owner must reconcile the interrupt");
loadstring("assert(feedback)")();
pool.dispose();
loadstring("assert(not feedback)")();
const closed = protect(() => createUnitCastController(pool, () => "nameplate1"));
if (closed.ok || !closed.reason.includes("requires an active scope")) error("Cannot reuse a disposed owner");
// Welcome tears down its preview source before the native child refs detach.
const preview = runtime.scope();
let previewReads = 0;
const binding = withReactiveScope(preview, () => {
    const display = computed(() => undefined);
    const visible = computed(() => showTime.value);
    return useCastBar(
        { display },
        {
            showTime: () => {
                previewReads++;
                return visible.value;
            },
        },
    );
});
if (!binding.ok) error(binding.reason);
const gauge = binding.value;
gauge.time(time);
const readsWhileMounted = previewReads;
gauge.time(undefined);
if (previewReads !== readsWhileMounted) error("Detaching a timer must not read its owner");
gauge.time(time);
if (previewReads === readsWhileMounted) error("Rebound timer must read the latest visibility");
gauge.icon(icon);
gauge.name(label);
gauge.latency(latency);
gauge.result(resultBar);
const beforeDispose = previewReads;
const disposed = preview.dispose();
if (!disposed.ok) error(disposed.reason);
gauge.time(undefined);
gauge.name(undefined);
gauge.icon(undefined);
gauge.latency(undefined);
gauge.result(undefined);
if (previewReads !== beforeDispose) error("Disposed preview read its visibility");
print("HUD cast parts ok");
