import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { createElement, ref, type UIElement } from "@kumi/core";
import { installAppUi } from "../../wow/app-ui";
import { createEvents } from "../../wow/events";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
import { Aura, matchesAuraStacks, useUnitAuras } from "kumi/ui";
declare const hiddenCount: number;
loadstring("hiddenCount = {} function issecretvalue(x) return x == hiddenCount end")();
if (!matchesAuraStacks("any", 2, hiddenCount) || matchesAuraStacks("atLeast", 2, hiddenCount)
    || !matchesAuraStacks("equal", 1, 0) || matchesAuraStacks("equal", 2, 3) || !matchesAuraStacks("atLeast", 2, 3)
    || matchesAuraStacks("equal", 1, undefined)) error("Aura stack visibility");
import type { Frame } from "../../wow/frames";
declare const parent: Frame;
declare function listen(this: void, event: string, handler?: unknown): void;
declare function verify(this: void, unit: string, reads: number, enabled: boolean): void;
loadstring(`
parent={}
function listen() end
function InCombatLockdown() return false end
AnchorUtil={FlowDirection={Right=1,Down=2}}
local calls, reads, enabled, unit=0,0,false,nil
local function noop() end
function CreateFrame()
    calls=calls+1
    return {
        SetEnabled=function(_,v) enabled=v end, Hide=noop, Show=noop, SetPoint=noop,
        ClearAllPoints=noop,SetSize=noop,SetFlowLayoutAnchorPoint=noop,SetFlowLayoutGrowthDirection=noop,
        SetFlowLayoutMaximumLineSize=function(_,w) assert(w==34.5) end,
        AddAuraGroup=function(_,key,filter,o)
            assert(key=="items" and filter=="HARMFUL" and o.maxFrameCount==4)
        end,
        SetUnit=function(_,v) unit=v end,
        UpdateAllAuras=function() reads=reads+1 end,
    }
end
function verify(token,n,on)
    assert(calls==1 and unit==token and n==reads and on==enabled,
        table.concat({calls,tostring(unit),reads,tostring(enabled)},":"))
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
        listen(event, handler);
        return () => listen(event);
    }),
    {} as Parameters<typeof installAppUi>[3],
);
function flush() {
    runtime.frameJobs.step(true);
    runtime.frameJobs.step(true);
}

const token = ref("nameplate1");
const revision = ref(0);
const visible = ref(true);
const mounted = withReactiveScope(scope, () => {
    const source = useUnitAuras(() => token.value, {
        size: 16,
        limit: 4,
        perRow: 2,
        gap: 2,
        filter: "HARMFUL",
        enabled: () => visible.value,
        owner: () => revision.value,
        render: (aura) => <Aura.Icon aura={aura} />,
    });
    const node: UIElement = <Aura.List source={source} />;
    return node;
});
if (!mounted.ok) error(mounted.reason);
const node = mounted.value;
if (node.kind !== "frame") error("Expected just the native host");
node.props.ref?.(parent);
node.props.ref?.(parent);
flush();
verify("nameplate1", 1, true);
revision.value++;
flush();
verify("nameplate1", 2, true);
visible.value = false;
flush();
verify("nameplate1", 2, false);
token.value = "nameplate2";
visible.value = true;
flush();
verify("nameplate2", 3, true);
scope.dispose();
verify("none", 3, false);
print("Aura list owner reuse and retirement OK");
