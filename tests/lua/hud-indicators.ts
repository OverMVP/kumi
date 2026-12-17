import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { ref } from "@kumi/core";
import { installAppUi } from "../../wow/app-ui";
import { createEvents } from "../../wow/events";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
import { useUnitPrediction, useUnitThreat, useRangeAlpha, useHealthPrediction } from "kumi/ui";
import { threatPercent, hasUnitPrediction, type Frame, type StatusBar, type UnitRange } from "@kumi/wow";
declare function listen(this: void, event: string, handler?: unknown, unit?: string): void;
declare function fire(this: void, event: string, unit: string): void;
declare function verify(
    this: void,
    count: number,
    heals: number,
    shield: number,
    absorb: number,
    overflow: number,
    alpha: number,
): void;
declare function restricted(this: void): UnitRange;
declare function removeMember(this: void): void;
declare function conceal(this: void): void;
declare const track: Frame, bar: StatusBar;
loadstring(`
local secret,frames,handlers,alpha,concealed={},{},{},1,false
function issecretvalue(v) return v==secret end
function listen(event,handler,unit)
    local key=event..(unit or "")
    handlers[key]=handlers[key] or {}
    if handler then table.insert(handlers[key],handler) else table.remove(handlers[key]) end
end
function fire(event,unit)
    for _,f in ipairs(handlers[event..unit] or handlers[event]) do f(event,unit) end
end
local exists=true
function UnitExists() return exists end
function UnitInRange() return false,true end
function removeMember() exists=false end
function UnitHealthMax() return 100 end
function UnitHealth() return 75 end
function UnitGetIncomingHeals() return concealed and secret or 15 end
function UnitGetTotalAbsorbs() return 30 end
function UnitGetTotalHealAbsorbs() return 5 end
function UnitDetailedThreatSituation() if concealed then return secret,secret,secret,secret end return true,3,100,152.6 end
function UnitThreatSituation() return secret end
function UnitThreatPercentageOfLead() return 53.1 end
function conceal() concealed=true end
function restricted() return {checked=true,within=secret} end
local function noop() end
track={SetAlpha=function(_,v) alpha=v end,SetClipsChildren=noop,
    SetAlphaFromBoolean=function(_,v,yes,no) assert(v==secret) alpha=no end}
bar={GetStatusBarTexture=function()return {}end,GetFrameLevel=function()return 4 end,GetWidth=function()return 110 end,HookScript=noop}
local texture={SetTexture=noop,SetVertexColor=noop,SetHorizTile=noop,SetVertTile=noop,SetPoint=noop,
    Hide=noop,Show=noop,SetWidth=noop,SetShown=noop,SetTexCoord=noop}
function CreateFrame(kind)
    assert(kind=="StatusBar")
    local f={SetFrameLevel=noop,CreateTexture=function()return texture end,SetStatusBarTexture=noop,
        SetMinMaxValues=noop,SetReverseFill=noop,SetPoint=noop,SetWidth=noop,SetAlpha=noop,Hide=noop,
        SetValue=function(self,value) self.amount=value end}
    table.insert(frames,f)
    return f
end
function verify(n,a,b,c,d,expected)
    assert(#frames==n and alpha==expected, #frames.."/"..alpha)
    if n==0 then return end
    for i,amount in ipairs({a,b,c,d}) do
        assert(frames[n-4+i].amount==(amount==-1 and secret or amount),"overlay "..i.." "..tostring(frames[n-4+i].amount))
    end
end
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
        listen(event, handler, options?.unit);
        return () => listen(event, undefined, options?.unit);
    }),
    {} as Parameters<typeof installAppUi>[3],
);
function flush() {
    runtime.frameJobs.step(true);
    runtime.frameJobs.step(true);
}

const revision = ref<number | undefined>(undefined);
const range = ref<UnitRange | undefined>({ within: false, checked: true });
const result = withReactiveScope(scope, () => {
    const threat = useUnitThreat("target");
    const bind = useRangeAlpha(range, 0.4);
    const prediction = useHealthPrediction({ revision, draw: (meter, reset) => meter.Update("party1", reset) });
    return { threat, bind, prediction };
});
if (!result.ok) error(result.reason);
const { threat, bind, prediction } = result.value;
if (threat.percent.value !== 53 || threat.status.value !== 3 || threatPercent({ scaled: 21.7 }, true) !== 22)
    error("Threat lead or fallback");
bind(track);
prediction.trackRef(track);
prediction.barRef(bar);
verify(0, 0, 0, 0, 0, 0.4);
revision.value = 1;
flush();
verify(4, 15, 30, 5, 20, 0.4);
range.value = restricted();
conceal();
revision.value = 2;
fire("UNIT_THREAT_LIST_UPDATE", "target");
flush();
if (threat.percent.value !== undefined || threat.status.value !== undefined) error("Stale threat");
verify(4, -1, 30, 5, 0, 0.4);
revision.value = undefined;
flush();
verify(4, 0, 0, 0, 0, 0.4);
prediction.barRef(undefined);
prediction.barRef(bar);
revision.value = 3;
flush();
verify(4, -1, 30, 5, 0, 0.4);
bind(undefined);
const fixed = withReactiveScope(scope, () => {
    const standalone = useUnitPrediction("party2");
    const alpha = useRangeAlpha("party2", 0.5);
    alpha(track);
    standalone.trackRef(track);
    standalone.barRef(bar);
});
if (!fixed.ok) error(fixed.reason);
verify(8, -1, 30, 5, 0, 0.5);
removeMember();
fire("GROUP_ROSTER_UPDATE", "");
flush();
verify(8, 0, 0, 0, 0, 0.5);
scope.dispose();
verify(8, 0, 0, 0, 0, 1);
if (!hasUnitPrediction("party1")) error("Restricted prediction suppressed");
loadstring(`
UnitGetTotalAbsorbs = function() return 0 end
UnitGetIncomingHeals = function() return 0 end
UnitGetTotalHealAbsorbs = function() return 0 end
`)();
if (hasUnitPrediction("target")) error("Empty prediction triggered native work");
loadstring("UnitGetIncomingHeals = function() error('unavailable') end")();
if (!hasUnitPrediction("target")) error("A failed read cannot establish an empty prediction");
print("Threat, opaque range, incoming healing, shields and recycled bars OK");
