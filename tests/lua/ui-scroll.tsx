import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { createElement, ref, type UIElement } from "@kumi/core";
import { useCarousel, useRollingRows, useVirtualList, useScrollArea, ScrollArea, Carousel } from "kumi/ui";
import type { Frame } from "../../wow/frames";
declare function error(this: void, msg: string): never;
declare function loadstring(this: void, s: string): (this: void) => void;
declare function wheel(this: void, n: number): void;
declare function resize(this: void): void;
declare function checkWheel(this: void, active: boolean): void;
declare const client: Frame;
loadstring(`
local enabled,handlers=false,{}
function InCombatLockdown() return false end
client = { HasScript=function() return true end, EnableMouseWheel=function(_,v) enabled=v end,
  IsProtected=function() return false end,IsForbidden=function() return false end,
  HookScript=function(_,name,callback) handlers[name]=callback end,
  GetWidth=function() return 300 end,GetHeight=function() return 125 end }
function wheel(n) if enabled then handlers.OnMouseWheel(client,n) end end
function resize()
  client.GetWidth=function() return 260 end
  client.GetHeight=function() return 180 end
  handlers.OnSizeChanged(client,260,180)
end
function checkWheel(active) assert(enabled==active) end
`)();
const runtime = createRuntime(
    () => () => {},
    (failure) => error(failure.reason),
);
const scope = runtime.scope();
const data = ref(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"]);
const key = ref("e");
const visible = ref(true);
let reads = 0;
const setup = withReactiveScope(scope, () => {
    const virtual = useVirtualList({
        items: () => { reads++; return data.value; }, enabled: () => visible.value, rowHeight: 20, visibleRows: 3,
    });
    const rolling = useRollingRows({ items: () => data.value, rowHeight: 20, visibleRows: 3 });
    rolling.onScroll(40);
    if (rolling.at(1) !== "b" || rolling.top(1) !== 20 || rolling.at(0) !== "f" || rolling.top(0) !== 100)
        error("Rolling rows rebound a retained slot");
    rolling.onScroll(0);
    if (rolling.at(0) !== "a" || rolling.top(0) !== 0) error("Rolling rows failed on reverse scroll");
    const carousel = useCarousel({
        items: () => data.value,
        selected: () => key.value,
        key: (id) => id,
        visible: 3,
        onChange: (id) => {
            key.value = id;
        },
    });
    const area = useScrollArea();
    const frame: UIElement = <ScrollArea.Viewport contentHeight={virtual.height} onScroll={virtual.onScroll} />;
    const step: UIElement = <Carousel.Step carousel={carousel} by={2} />;
    return { virtual, carousel, frame, step, area };
});
if (!setup.ok) error(setup.reason);
const { virtual, carousel, frame, step, area } = setup.value;
if (frame.kind !== "scrollview" || step.kind !== "button" || area === undefined) error("Missing native surface");
area.bindWidth(client);
area.bindContent(client);
if (area.width.value !== 300 || area.height.value !== 125) error("Native content measurements");
resize();
if (Number(area.width.value) !== 260 || Number(area.height.value) !== 180) error("Viewport resize");
const slots = virtual.slots.value;
if (slots.length !== 5 || virtual.height.value !== 240) error("Overscan");
frame.props.onScroll?.(61.5);
if (virtual.at(0) !== "c" || virtual.spacer.value !== 40) error("Fractional offset");
frame.props.onScroll?.(180);
if (virtual.at(4) !== "l" || virtual.slots.value !== slots) error("Recycled tail");
if (carousel.at(1) !== "e") error("Initial centering");
carousel.bind(client);
checkWheel(true);
wheel(-1);
if (carousel.at(1) !== "f" || key.value !== "e") error("Browsing selected a value");
step.props.onClick?.({} as never);
carousel.select(1);
runtime.frameJobs.step(true);
if (String(key.value) !== "h") error("Click after paging");
data.value = ["a", "b"];
runtime.frameJobs.step(true);
if (virtual.at(2) !== undefined || virtual.at(0) !== "a" || virtual.slots.value !== slots || carousel.at(0) !== "a")
    error("Shrink");
checkWheel(false);
visible.value = false;
runtime.frameJobs.step(true);
const asleep = reads;
data.value = ["a", "b", "c", "d"];
runtime.frameJobs.step(true);
if (virtual.at(0) !== undefined || Number(virtual.height.value) !== 0 || reads !== asleep) error("Hidden list read stale data");
visible.value = true;
runtime.frameJobs.step(true);
if (virtual.at(0) !== "a" || virtual.slots.value !== slots) error("Wake should reuse slots with fresh data");
checkWheel(true);
scope.dispose();
checkWheel(false);
