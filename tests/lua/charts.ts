import { ref, type ReadonlyRef } from "../../src/reactivity";
import { layoutSizeParent } from "../../wow/layout-view";
import { currentScope, withReactiveScope } from "../../src/reactive-scope";
import { createRuntime } from "../../src/runtime";
import type { FrameStep } from "../../src/frame-scheduler";
import { Chart, PieChart, useChart, useChartScale, usePieChart, type ChartPoint, type PieSlice } from "../../ui/charts";
import type { Frame } from "../../wow/frames";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, code: string): (this: void) => void;
declare function plotHost(this: void): Frame;
declare function resizeHost(this: void): void;

loadstring(`
local host = { w = 0, h = 0, lines = {}, fills = {} }
function InCombatLockdown() return false end
function host:IsProtected() return false end
function host:IsForbidden() return false end
function host:HasScript() return true end
function host:HookScript(name, f) self[name] = f end
function host:GetSize() return self.w, self.h end
function plotHost() return host end
function resizeHost() host.w = 208 host:OnSizeChanged(host.w, host.h) end
local function part(list)
    local p = { vertices = {} }
    list[#list+1] = p
    function p:SetStartPoint(_,_,x,y) self.x1, self.y1 = x,y end
    function p:SetEndPoint(_,_,x,y) self.x2, self.y2 = x,y end
    function p:SetTexture(path) self.path = path; return true end
    function p:SetVertexColor(r,g,b,a) self.r,self.g,self.b=r,g,b self.gradient=nil end
    function p:SetColorTexture(r,g,b,a) self.r,self.g,self.b=r,g,b end
    function p:SetVertexOffset(i,x,y) self.vertices[i] = {x,y} end
    function p:SetGradient(direction, from, to) self.gradient = {direction,from,to} end
    function p:SetThickness(v) self.thickness = v end
    function p:SetPoint() end
    function p:ClearAllPoints() end
    function p:SetSize(x,y) self.w,self.h=x,y end
    function p:Hide() self.shown = false end
    function p:Show() self.shown = true end
    return p
end
function host:CreateLine() return part(self.lines) end
function host:CreateTexture() return part(self.fills) end
function CreateColor(...) return {...} end
`)();

let pending: FrameStep | undefined;
const runtime = createRuntime(() => () => {}, failure => error(failure.reason), protect, {
    driver: { nowMs: () => 0, start(step) { pending = step; return () => { pending = undefined; }; } },
});
function drain() { while (pending !== undefined) { const step = pending; if (step() === undefined && pending === step) pending = undefined; } }
const scope = runtime.scope();
const points = ref<readonly ChartPoint[]>([{ x: 0, y: 0 }, { x: 2, y: 1 }, { x: 4, y: 3 }]);
const slices = ref<readonly PieSlice[]>([{ value: 1, color: "#ff0000" }, { value: 3, color: "#00ff00" }]);
if (layoutSizeParent(plotHost()) === undefined) error("No layout size parent");
const stepState = useChart(points, { stepped: true });
const area = withReactiveScope(scope, () => Chart.Area({ state: stepState }));
if (!area.ok) error(area.reason);
area.value.props.ref?.(plotHost());
loadstring("local f=plotHost() f.w=120 f.h=60")();
drain();
loadstring("local f=plotHost() assert(#f.fills == 2 and #f.lines == 0, 'standalone area')")();
const line = withReactiveScope(scope, () => {
    if (currentScope() === undefined || !scope.isActive()) error("Missing reactive scope");
    return Chart.Line({ state: stepState });
});
if (!line.ok) error(line.reason);
if (line.value.props.ref === undefined) error("Missing chart ref");
line.value.props.ref(plotHost());
drain();
loadstring(`
local f = plotHost()
assert(#f.lines == 4 and #f.fills == 2, "step edges: "..#f.lines.." lines / "..#f.fills.." fills, observer "..type(f.OnSizeChanged))
assert(f.lines[1].y1 == f.lines[1].y2 and f.lines[2].x1 == f.lines[2].x2)
assert(f.lines[4].x2 == 119 and f.lines[4].y2 == 59)
`)();
resizeHost();
drain();
loadstring("local f=plotHost() assert(#f.lines==4 and f.lines[4].x2==207, 'resize reuses lines')")();
points.value = [{ x: 1, y: -3 }, { x: 3, y: 0, gapBefore: true }, { x: 5, y: 3 }];
drain();
loadstring("local f=plotHost() assert(f.lines[1].x1 == 104 and f.lines[2].shown and not f.lines[3].shown and not f.fills[2].shown, 'gap skips stroke and area')")();
const marker = withReactiveScope(scope, () => Chart.Point({ state: stepState, index: 1 }));
const latest = withReactiveScope(scope, () => Chart.Point({ state: stepState, index: "last" }));
if (!latest.ok) error(latest.reason);
const latestX = latest.value.props.cssVars?.["--chart-x"] as ReadonlyRef<string>;
if (latestX.value !== "100%") error("Latest marker stays on the last observation");
if (!marker.ok) error(marker.reason);
const markerVisible = marker.value.props.shown as ReadonlyRef<boolean>;
const markerX = marker.value.props.cssVars?.["--chart-x"] as ReadonlyRef<string>;
const markerY = marker.value.props.cssVars?.["--chart-y"] as ReadonlyRef<string>;
if (!markerVisible.value || markerX.value !== "50%" || markerY.value !== "50%") error("Gap retains its point");
const middle = stepState.positions.value[1];
if (middle.x !== 0.5 || middle.y !== 0.5) error("Overlay position");
points.value = [{ x: 2, y: 4 }, { x: 1, y: 3 }];
drain();
if (stepState.positions.value.length !== 0) error("Invalid samples cannot produce markers");
loadstring("local f=plotHost() assert(not f.lines[1].shown and not f.fills[1].shown)")();
points.value = [{ x: 4, y: 9 }];
drain();
if (String(latestX.value) !== "50%") error("Latest marker follows a shorter series");
loadstring("local f=plotHost() assert(f.lines[1].shown and not f.lines[2].shown and not f.fills[2].shown)")();
points.value = [];
drain();
loadstring("local f=plotHost() assert(not f.lines[1].shown and not f.fills[1].shown)")();
if (!stepState.empty.value) error("Empty state failed");
if (markerVisible.value) error("An empty chart must hide its markers");
if ((latest.value.props.shown as ReadonlyRef<boolean>).value) error("No endpoint on an empty chart");
line.value.props.ref?.();
area.value.props.ref?.();
const pieState = usePieChart(slices);
const pie = withReactiveScope(scope, () => PieChart.Sectors({ state: pieState }));
if (!pie.ok) error(pie.reason);
pie.value.props.ref?.(plotHost());
drain();
loadstring(`
local f = plotHost()
assert(#f.fills==34)
local first, endQuarter, second = f.fills[3], f.fills[10], f.fills[11]
assert(first.w==60 and first.r==1 and second.g==1)
assert(first.vertices[1][1]==30 and first.vertices[1][2]==0, "starts at twelve")
assert(math.abs(endQuarter.vertices[4][1])<0.00001 and math.abs(endQuarter.vertices[4][2]-30)<0.00001, "quarter ends at three")
`)();
slices.value = [{value:0, color:"#ff0000"}];
drain();
loadstring("for _,f in ipairs(plotHost().fills) do assert(not f.shown) end")();
if (!pieState.empty.value) error("Zero-weight pie should be empty");
slices.value = [{value:1, color:"#f0f0f0"}];
drain();
loadstring("assert(#plotHost().fills==34 and plotHost().fills[3].shown)")();
const curve = useChart(points);
const fill = withReactiveScope(scope, () => Chart.Area({ state: curve, color: "#ff0000" }));
if (!fill.ok) error(fill.reason);
fill.value.props.ref?.(plotHost());
const normal = withReactiveScope(scope, () => Chart.Line({ state: curve, color: "#ff0000" }));
if (!normal.ok) error(normal.reason);
normal.value.props.ref?.(plotHost());
points.value = [{ x: 1, y: -2 }, { x: 3, y: 1 }, { x: 4, y: 2 }];
drain();
loadstring(`
local f = plotHost()
local s = f.lines[5]
assert(#f.lines == 6 and s.x1 == 1 and s.y1 == 1)
assert(math.abs(s.x2 - (1 + 206*2/3)) < 0.001 and s.y2 == 44.5, "continuous line uses x spacing and signed y range")
assert(f.fills[35].gradient[1] == "VERTICAL" and f.fills[35].vertices[1][2] == -43.5)
`)();
if (!markerVisible.value || String(markerY.value) !== "25%") error("Marker follows updated signed bounds");
points.value = [{ x: 2, y: 1 }, { x: 1, y: 4 }];
drain();
loadstring("local f=plotHost() assert(not f.lines[5].shown and not f.fills[35].shown, 'unsorted input')")();
const history = ref<readonly ChartPoint[]>([{ x: 0, y: 100 }, { x: 4, y: 120 }]);
const limit = ref<readonly ChartPoint[]>([{ x: 1, y: 105 }, { x: 4, y: 105 }]);
const scale = useChartScale([history, limit], { padding: 0 });
const comparison = useChart(limit, { scale });
const guide = withReactiveScope(scope, () => Chart.Line({ state: comparison }));
if (!guide.ok) error(guide.reason);
guide.value.props.ref?.(plotHost());
drain();
loadstring("local l=plotHost().lines[7] assert(l.x1==52.5 and l.y1==15.5 and l.x2==207, 'shared axes respect a shorter series')")();
const start = comparison.positions.value[0];
if (start.x !== 0.25 || start.y !== 0.25) error("Shared axes lost the reference marker");
history.value = [{ x: 0, y: 100 }, { x: 4, y: 110 }];
drain();
if (comparison.positions.value[0].y !== 0.5) error("Sibling must rescale the marker");
loadstring("assert(plotHost().lines[7].y1==30, 'sibling must rescale the stroke')")();
history.value = [];
drain();
loadstring("local l=plotHost().lines[7] assert(l.x1==1 and l.y1==30, 'center constant values')")();
limit.value = [{ x: 1, y: 0.25 }, { x: 4, y: 0.25 }];
drain();
if (comparison.positions.value[0].y !== 0.5) error("A flat 25% series must remain centered");
loadstring("assert(plotHost().lines[7].y1==30, 'center constant rates')")();
// A textured stroke overlaps internal joins but leaves gaps and the two ends of the plot intact.
const maskedPoints = ref<readonly ChartPoint[]>([{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 2 },
    { x: 2, y: 2, gapBefore: true }, { x: 3, y: 2 }]);
const masked = withReactiveScope(scope, () => Chart.Line({ state: useChart(maskedPoints), strokeTexture: "ChartStroke", color: "#00ff00" }));
if (!masked.ok) error(masked.reason);
masked.value.props.ref?.(plotHost());
drain();
loadstring(`
local lines=plotHost().lines
local a,b,c=lines[8],lines[9],lines[10]
assert(a.path=="ChartStroke" and a.thickness==2.5 and a.g==1 and a.r==0)
assert(a.x1==1 and a.x2>b.x1 and b.y1<a.y2, "join must cover the corner")
assert(b.y2==59 and c.x1>b.x2 and c.x2==207, "preserve bounds and gaps")
`)();
// Uneven gather times, an idle plateau and a gap in history.
const ink = ref("#00ff00");
const observations = ref<readonly ChartPoint[]>([{x: 0, y: 0}, {x: 3, y: 8}, {x: 4, y: 8},
    {x: 5, y: 10, gapBefore: true}, {x: 8, y: 0}]);
const mountedState = withReactiveScope(scope, () => useChart(observations, { smooth: true }));
if (!mountedState.ok) error(mountedState.reason);
const smoothed = mountedState.value;
if (smoothed.bounds.value !== smoothed.bounds.value || smoothed.positions.value !== smoothed.positions.value)
    error("Mounted layers must share a cached projection while the observations are unchanged");
const spark = withReactiveScope(scope, () => Chart.Line({ state: smoothed, color: ink }));
const shade = withReactiveScope(scope, () => Chart.Area({ state: smoothed, color: ink }));
if (!spark.ok) error(spark.reason);
if (!shade.ok) error(shade.reason);
loadstring("local f=plotHost() f.startFill=#f.fills")();
spark.value.props.ref?.(plotHost());
shade.value.props.ref?.(plotHost());
drain();
loadstring(`
local f=plotHost()
assert(#f.lines>13 and #f.lines-10==#f.fills-f.startFill)
for i=11,#f.lines do
    local l=f.lines[i]
    assert(l.x2<=104 or l.x1>=129.75, "do not interpolate over a gap")
    if l.x2<=104 then assert(l.y1<=l.y2 and l.y2<=47.41, "no invented gain") end
    if l.x1>=129.75 then assert(l.y1>=l.y2 and l.y2>=1) end
end
assert(f.lines[11].y2 < 2 and f.lines[#f.lines].y2==1)
f.lineCount=#f.lines
`)();
ink.value = "#ff0000";
drain();
loadstring("local f=plotHost() assert(#f.lines==f.lineCount and f.lines[11].r==1 and f.lines[11].g==0 and f.fills[#f.fills].gradient[3][1]==1 and f.fills[#f.fills].gradient[3][4]==0.32, 'repaint pooled geometry on theme change')")();
const flat = withReactiveScope(scope, () => Chart.Area({ state: smoothed, color: ink, gradient: false, opacity: 0.1 }));
if (!flat.ok) error(flat.reason);
if (flat.value.props.opacity !== 0.1) error("Keep opacity on the area host only");
flat.value.props.ref?.(plotHost());
drain();
loadstring("local f=plotHost() local area=f.fills[#f.fills] assert(area.r==1 and area.g==0 and not area.gradient)")();
scope.dispose();
resizeHost();
drain();
loadstring("for _,f in ipairs(plotHost().fills) do assert(not f.shown, 'released plot') end")();
