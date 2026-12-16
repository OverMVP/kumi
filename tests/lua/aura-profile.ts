import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { ref } from "@kumi/core";
import { useAuraList, useAuraListProfile } from "kumi/ui";
import { createEvents } from "../../wow/events";
import type { Frame } from "../../wow/frames";
import { installAppUi } from "../../wow/app-ui";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, ...args: unknown[]): void;
declare function loadstring(this: void, code: string): (this: void) => void;
declare function check(this: void, groups: number, active: number, reads: number): void;
declare function reset(this: void): void;
declare function memory(this: void, start: boolean): number;
declare const parent: Frame;
loadstring(`
parent={}
function InCombatLockdown() return false end
AnchorUtil={FlowDirection={Right=1,Down=2}}
local calls, reads, active
function reset() calls,reads,active=0,0,0 end
local function noop() end
function CreateFrame()
    return {
        SetEnabled=function(self,v)
            if self.on and not v then active=active-1 elseif not self.on and v then active=active+1 end
            self.on=v
        end, Hide=noop, Show=noop, SetPoint=noop,
        SetUnit=function(self,v) self.unit=v end, SetAuraGroupEnabled=noop,
        ClearAllPoints=noop,SetSize=noop,SetFlowLayoutAnchorPoint=noop,SetFlowLayoutGrowthDirection=noop,
        SetFlowLayoutMaximumLineSize=noop,
        AddAuraGroup=function(self,key,filter,o)
            calls=calls+1
            for i=1,10 do o.initializeFrame({}) end
        end,
        UpdateAllAuras=function(self) assert(self.on and self.unit~='none') reads=reads+1 end,
    }
end
function check(n,on,r)
    assert(calls==n and active==on and reads==r,table.concat({calls,active,reads},","))
end
function memory(start)
    if start then collectgarbage("collect") collectgarbage("stop") end
    local kb=collectgarbage("count")
    if not start then collectgarbage("restart") end
    return kb
end
`)();

function exercise(count: number, share: boolean, prune = false) {
    reset();
    const runtime = createRuntime(() => () => {}, f => error(f.reason), protect);
    const scope = runtime.scope();
    installAppUi(runtime,scope,createEvents(() => () => {}),{} as Parameters<typeof installAppUi>[3]);
    const adaptive = ref(false);
    const combat = ref(false);
    const revision = ref(0);
    let layouts = 0, plans = 0, buttons = 0;
    const input = {
        keys: ["all","combat"], baseSize: 16,
        layout: () => {layouts++; return {size:16,perRow:2,limit:4,gap:2};},
        placement: () => ({ origin:"TOPLEFT", grow:["Right","Down"] } as const),
        plan: () => {
            plans++;
            const only = adaptive.value && combat.value;
            return {filterRevision:0,rules:{
                all:{filter:"HELPFUL",enabled:!only},
                combat:{filter:"HELPFUL|RAID_IN_COMBAT",enabled:only},
            }};
        },
        template: () => {buttons++;},
    };
    const before = memory(true);
    const setup = withReactiveScope(scope, () => {
        const profile = useAuraListProfile({...input, available: key => !prune || key === "all" || adaptive.value});
        for (let i=1;i<=count;i++) {
            const owner = i===1 ? () => revision.value : () => 0;
            const unit = count === 5 && i === 5 ? "player" : (count === 5 ? "party" : "raid") + String(i);
            const list = share ? useAuraList({profile,unit,owner,enabled:()=>true}) :
                useAuraList({...input, initialize:input.template,unit,owner,enabled:()=>true});
            list.bind(parent);
        }
    });
    if (!setup.ok) error(setup.reason);
    function flush() {runtime.frameJobs.step(true); runtime.frameJobs.step(true);}
    flush();
    const delta=memory(false)-before;
    const initial=count*(prune ? 1 : 2);
    check(initial,count,count);
    if (buttons!==initial*10 || (share && (layouts!==1 || plans!==1))) error("initial work");
    print("members",count,"shared",share,"pruned",prune,"KiB",delta,"layouts",layouts,"plans",plans,"buttons",buttons);
    revision.value++;
    flush();
    check(initial,count,count+1);
    if (share && (layouts!==1 || plans!==1)) error("owner invalidated profile");
    adaptive.value=true;
    flush();
    const after=prune ? count*3 : initial;
    const reads=prune ? count*2+1 : count+1;
    check(after,count,reads);
    combat.value=true;
    flush();
    check(after,count,reads);
    if (share && (Number(plans)!==3 || layouts!==1)) error("expected one adaptive plan per change");
    adaptive.value=false;
    flush();
    check(after,count,reads);
    scope.dispose();
    check(after,0,reads);
}
exercise(5,false);
exercise(5,true);
exercise(40,false);
exercise(40,true);
exercise(5,true,true);
exercise(40,true,true);
