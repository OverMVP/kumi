import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { createElement, ref, type UIElement } from "@kumi/core";
import { installAppUi } from "../../wow/app-ui";
import { createEvents } from "../../wow/events";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
import { ActionButton, actionBindings, useActionButtons, useActionKeyText } from "kumi/ui";
declare function listen(this: void, event: string, handler?: unknown): void;
declare function fire(this: void, event: string, ...args: unknown[]): void;
declare function verify(this: void, normal: number, charged: number, items: number, ranges: number): void;
loadstring(`
local handlers,counts,ranges={},{0,0,0,0},0
function listen(event,handler)
    assert(not handler or not handlers[event])
    handlers[event]=handler
end
function fire(event,...) handlers[event](event,...) end
function GetActionInfo(slot) return slot==3 and "item" or "spell",slot end
function GetBindingKey(command) return "SHIFT-1" end
function GetBindingText(key) return "s1" end
local function no() return false end
local function yes() return true end
local duration={IsZero=no}
local secret={}
function issecretvalue(value) return value==secret end
C_ActionBar={
    HasAction=yes, GetActionTexture=function(i) return 100+i end,
    GetSpell=function(i) return i end,GetActionText=function() end,
    GetActionCharges=function(i) if i==2 then return {maxCharges=secret} end end,
    GetActionChargeDuration=function(i) assert(i==2) return duration end,
    GetActionCooldownDuration=function() return duration end,
    GetActionDisplayCount=function(i) counts[i]=counts[i]+1 return tostring(i) end,
    EnableActionRangeCheck=function(i,v) ranges=ranges+(v and 1 or -1) end,
    IsConsumableAction=no,IsStackableAction=no,IsActionInRange=yes,IsUsableAction=yes,
    IsCurrentAction=no,IsAutoRepeatAction=no,
}
function verify(a,b,c,r)
    assert(counts[1]==a and counts[2]==b and counts[3]==c and ranges==r,table.concat(counts,",").."/"..ranges)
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

const slot = ref<number | undefined>(2);
const hidden = ref(false);
const result = withReactiveScope(scope, () => {
    const buttons = useActionButtons();
    const keys = useActionKeyText();
    buttons.useSlot(() => 1);
    const action = buttons.useSlot(
        () => slot.value,
        () => hidden.value,
    );
    const item = buttons.useSlot(() => 3);
    const root: UIElement = (
        <ActionButton.Root slot={slot}>
            <ActionButton.Icon action={action} />
            <ActionButton.Count action={action} />
            <ActionButton.Cooldown action={action} />
            <ActionButton.Recharge action={action} />
            <ActionButton.Key command="ACTIONBUTTON2" keyText={keys.keyText} />
        </ActionButton.Root>
    );
    return { action, root, keys, buttons, item };
});
if (!result.ok) error(result.reason);
const { action, root, keys, item } = result.value;
const enabled = ref(false);
let keyReads = 0;
const shortcut = actionBindings.key(() => { keyReads++; return "ACTIONBUTTON2"; }, keys.keyText, () => enabled.value);
if (shortcut.value !== "" || keyReads !== 0) error("Hidden keys must not resolve commands");
enabled.value = true;
if (String(shortcut.value) !== "s1" || Number(keyReads) !== 1) error("A custom surface can reuse the SDK key binding");
if (root.kind !== "button") error("Not a native button");
if (root.props.secureActionSlot !== slot) error("Lost slot binding");
if (root.children.length !== 5) error("Unexpected children " + String(root.children.length));
if (keys.keyText("ACTIONBUTTON2") !== "s1") error("Incorrect key text");
flush();
verify(1, 1, 1, 3);
if (action.recharge === undefined || action.visual.texture !== 102)
    error("Unknown charge capability must keep recharge");
fire("ACTION_USABLE_CHANGED", [{ slot: 2, usable: false, noMana: true }]);
if (action.usable.value || !action.noResource.value) error("Usability delta missed the button");
fire("SPELL_UPDATE_CHARGES");
fire("SPELL_UPDATE_CHARGES");
fire("BAG_UPDATE_DELAYED");
flush();
verify(1, 2, 2, 3);
hidden.value = true;
flush();
fire("SPELL_UPDATE_CHARGES");
flush();
verify(1, 2, 2, 2);
hidden.value = false;
flush();
verify(1, 3, 2, 3);
slot.value = 4;
flush();
if (Number(action.visual.texture) !== 104 || action.recharge !== undefined) error("Stale page");
slot.value = undefined;
flush();
if (action.cooldown !== undefined || action.recharge !== undefined || action.countText !== "" || action.visual.present)
    error("Unassigned slot has stale artwork");
verify(1, 3, 2, 2);
const other = withReactiveScope(scope, () => result.value.buttons.useSlot(() => 2));
if (!other.ok) error(other.reason);
slot.value = 2;
flush();
verify(1, 5, 2, 3);
loadstring(`
currentReads, usableReads, timerReads = 0, 0, 0
C_ActionBar.IsCurrentAction = function(i) currentReads=currentReads+1 return i==2 end
C_ActionBar.IsUsableAction = function(i) usableReads=usableReads+1 return i~=2,i==2 end
C_ActionBar.GetActionCooldownDuration = function(i) timerReads=timerReads+1 end
`)();
fire("PLAYER_REGEN_DISABLED");
fire("PLAYER_ENTER_COMBAT");
fire("ACTIONBAR_UPDATE_USABLE");
fire("ACTIONBAR_UPDATE_COOLDOWN");
flush();
verify(1, 6, 3, 3);
loadstring("assert(currentReads==3 and usableReads==3 and timerReads==3)")();
if (!action.current.value || !other.value.current.value || other.value.usable.value || !action.noResource.value)
    error("Overlapping pages missed combat updates");
if (action.cooldown !== undefined || other.value.cooldown !== undefined || other.value.recharge !== action.recharge)
    error("Duplicate action timers diverged");
loadstring("C_ActionBar.HasAction=function(i) return i~=2 end")();
fire("ACTIONBAR_SLOT_CHANGED", 2);
fire("ACTIONBAR_UPDATE_STATE");
flush();
if (action.visual.present || other.value.visual.present || other.value.recharge !== undefined)
    error("Clearing a shared slot did not clear both bars");
fire("PLAYER_REGEN_ENABLED");
fire("PLAYER_LEAVE_COMBAT");
flush();
verify(1, 6, 4, 3);
loadstring("assert(currentReads==7) C_ActionBar.HasAction=function() return true end")();
fire("ACTIONBAR_UPDATE_STATE");
fire("ACTIONBAR_SLOT_CHANGED", 2);
flush();
verify(1, 7, 4, 3);
if (!other.value.visual.present || !action.current.value) error("A local change must repopulate an empty slot");
loadstring("assert(currentReads==10)")();
if (String(action.countText) !== "2") error("A charged spell must keep its native count");
loadstring("C_Item={GetItemCount=function(id) assert(id==3) return 1 end}")();
fire("BAG_UPDATE_DELAYED");
flush();
if (String(item.countText) !== "1") error("The last item must show its count");
loadstring("C_Item.GetItemCount=function() return 0 end")();
fire("BAG_UPDATE_DELAYED");
flush();
if (String(item.countText) !== "0") error("An exhausted item must show zero");
loadstring(`
GetActionInfo=function(i) return "spell",i end
C_ActionBar.GetActionDisplayCount=function(i) assert(i==3) return "" end
`)();
fire("ACTIONBAR_SLOT_CHANGED", 3);
flush();
if (item.countText !== "") error("A spell without stacks must clear the item count");
scope.dispose();
verify(1, 7, 4, 0);
print("Shared action dispatch, restricted charges and range lifecycle OK");
