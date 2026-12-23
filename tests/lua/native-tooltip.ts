import { ref } from "../../src/reactivity";
import { createRuntime } from "../../src/runtime";
import type { FrameStep } from "../../src/frame-scheduler";
import type { Frame } from "../../wow/frames";
import { createNativeTooltipPort } from "../../wow/native-tooltip";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, code: string): (this: void) => void;
declare const clockButton: Frame;

loadstring(`
clockButton = {}
GameTooltip = {}
function GameTooltip:SetOwner(owner, anchor) self.owner=owner self.anchor=anchor end
function GameTooltip:GetOwner() return self.owner end
function GameTooltip:SetText(text, r, g, b) self.title=text self.r=r self.g=g self.detail=nil end
function GameTooltip:AddLine(text, r, g, b) self.detail=text self.b=b end
function GameTooltip:ClearAllPoints() end
function GameTooltip:SetPoint(p, owner, edge, x, y) self.point=p self.edge=edge self.offset=y end
function GameTooltip:Show() self.visible=true end
function GameTooltip:Hide() self.visible=false end
function GameTooltip:SetItemByID(id) self.item=id end
`)();
let pending: FrameStep | undefined;
const runtime = createRuntime(() => () => {}, failure => error(failure.reason), protect, {
    driver: { nowMs: () => 0, start(step) { pending = step; return () => { pending = undefined; }; } },
});
function drain() { while (pending) { const step = pending; if (step() === undefined && pending === step) pending = undefined; } }
const scope = runtime.scope();
const title = ref("#ff0000");
const port = createNativeTooltipPort({ title, body: ref("#0000ff") });
const opened = port.open(clockButton, {
    content: "Local time 03:42\nOpen settings", position: { point: "BOTTOM", y: -7 },
}, scope);
if (!opened.ok) error(opened.reason);
drain();
loadstring(`
local tip=GameTooltip
assert(tip.visible and tip.title=="Local time 03:42" and tip.detail=="Open settings")
assert(tip.r==1 and tip.b==1 and tip.point=="TOP" and tip.edge=="BOTTOM" and tip.offset==-7)
`)();
title.value = "#00ff00";
drain();
loadstring("assert(GameTooltip.g==1 and GameTooltip.r==0)")();
opened.value();
loadstring("assert(not GameTooltip.visible)")();
loadstring(`
function GameTooltip:SetItemKey(id, level, suffix, required)
    self.key = { id, level, suffix, required }
end
function GameTooltip:SetHyperlink(link) self.link = link end
`)();
const gear = ref({kind:"item" as const, id:13036, itemLevel:57, itemSuffix:6, requiredLevel:52, link:"item:13036"});
const variant = port.open(clockButton, { content: () => gear.value }, scope);
if (!variant.ok) error(variant.reason);
drain();
loadstring("assert(GameTooltip.link=='item:13036' and not GameTooltip.key)")();
gear.value = {kind:"item", id:13036, itemLevel:57, itemSuffix:6, requiredLevel:52, link:""};
drain();
loadstring("local k=GameTooltip.key assert(k[1]==13036 and k[2]==57 and k[3]==6 and k[4]==52)")();
variant.value();
loadstring(`
function GameTooltip_SuppressAutomaticCompareItem(tip) tip.suppressed=true end
function GameTooltip_ShowCompareItem(tip) assert(tip.visible) tip.shopping=true end
function GameTooltip:Hide() self.shopping=nil self.visible=false end
`)();
const compare = ref(false);
const limited = port.open(clockButton, { content: () => ({kind:"item", id:765, compare:compare.value}) }, scope);
if (!limited.ok) error(limited.reason);
drain();
loadstring("assert(GameTooltip.suppressed and not GameTooltip.shopping)")();
compare.value = true;
drain();
loadstring("assert(GameTooltip.shopping)")();
compare.value = false;
drain();
loadstring("assert(not GameTooltip.shopping and GameTooltip.visible)")();
limited.value();
const managed = createNativeTooltipPort(undefined, compare);
const hovered = managed.open(clockButton, {content: gear.value}, scope);
if (!hovered.ok) error(hovered.reason);
drain();
loadstring("assert(GameTooltip.suppressed and not GameTooltip.shopping)")();
compare.value = true;
drain();
loadstring("assert(GameTooltip.shopping) GameTooltip.owner={} GameTooltip.shopping=nil")();
compare.value = false;
drain();
loadstring("assert(GameTooltip.owner~=clockButton and GameTooltip.visible)")();
hovered.value();
compare.value = true;
const ignored = managed.open(clockButton, {content: {kind:"item", id:765, compare:false}}, scope);
if (!ignored.ok) error(ignored.reason);
drain();
loadstring("assert(not GameTooltip.shopping)")();
ignored.value();
const item = port.open(clockButton, { content: {kind:"item", id:765} }, scope);
if (!item.ok) error(item.reason);
drain();
loadstring("assert(GameTooltip.item==765 and GameTooltip.visible) GameTooltip.owner={}")();
scope.dispose();
loadstring("assert(GameTooltip.visible, 'do not hide another tooltip owner')")();
