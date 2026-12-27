import { createRuntime } from "../../src/runtime";
import { configureAnimations, presets } from "../../animation";
import { prepareAuraAnimation } from "../../wow/aura-button";
import { createElement, Fragment, ref, type UIElement } from "@kumi/core";
import { Aura as Parts } from "kumi/ui";
import { mountAuraButton, prepareAuraButton, type AuraButtonRegions } from "../../wow/aura-view";
import type { AuraButton } from "../../wow/aura-container";
import type { Texture } from "../../wow/frames";
import { installAppUi } from "../../wow/app-ui";
import { createEvents } from "../../wow/events";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function button(this: void): AuraButton;
declare function verify(this: void, owner: AuraButton, icon: Texture | undefined, width: number): void;
declare function cost(this: void, run: (this: void) => void): number;

loadstring(`
local methods = {}
local mt = {__index=methods}
local function noop() end
function button() return setmetatable({}, mt) end
function CreateFrame(kind, name, parent)
    return setmetatable({parent=parent}, mt)
end
function methods:CreateTexture() return CreateFrame(nil,nil,self) end
methods.CreateFontString = methods.CreateTexture
function methods:IsForbidden() return false end
function methods:IsProtected() return false,false end
function methods:SetWidth(w) self.width=w end
function methods:SetSize(w,h) self.width=w end
function methods:SetIcon(t) self.icon=t end
function methods:SetApplicationCount(t) self.stacks=t end
function methods:SetDurationCooldown(t) self.swipe=t end
function methods:SetDurationText(t) self.clock=t end
function methods:SetMouseMotionEnabled(on) self.hover=on end
function methods:SetMouseClickEnabled(on) self.click=on end
methods.EnableMouse=noop
methods.ClearAllPoints=noop
methods.SetPoint=noop
methods.SetHeight=noop
methods.SetText=noop
methods.SetStatusBarTexture=noop
methods.SetStatusBarColor=noop
methods.SetMinMaxValues=noop
methods.SetValue=noop
function methods:SetApplicationBar(bar,options)
    assert(bar.parent == self and options.minApplications==0 and options.maxApplications==5)
    self.applications=bar
end
methods.SetTexture=noop
methods.SetVertexColor=noop
methods.SetVertTile=noop
methods.SetHorizTile=noop
methods.SetFrameLevel=noop
methods.SetAllPoints=noop
function methods:GetFrameLevel() return 1 end
function verify(b,icon,w)
    assert(icon and b.icon==icon and b.icon.width==w and b.width==20)
    assert(b.icon.parent==b and b.swipe.parent==b and b.clock.parent==b and b.stacks.parent==b)
    assert(b.stacks~=b.clock and b.hover==false and b.click==false)
end
function cost(run)
    for i=1,10 do run() end
    collectgarbage("collect")
    collectgarbage("stop")
    local before=collectgarbage("count")
    for i=1,100 do run() end
    local delta=collectgarbage("count")-before
    collectgarbage("restart")
    return delta
end
`)();

const runtime = createRuntime(() => () => {}, failure => error(failure.reason), protect);
const scope = runtime.scope();
installAppUi(runtime, scope, createEvents(() => () => {}), {} as Parameters<typeof installAppUi>[3]);
const width = ref(17);
const layout = { width: 20, height: 20, tooltip: "hidden" } as const;
const stackLayout = { ...layout, icon: false, count: false, duration: false,
    applications: {minApplications: 0, maxApplications: 5} } as const;
const stackOwner = button();
const registered = mountAuraButton(stackOwner, stackLayout, regions =>
    <statusbar min={0} max={5} value={0} width={20} height={20} ref={regions.applications} />);
if (!registered.ok) error(registered.reason);
if (!(stackOwner as AuraButton & { applications?: object }).applications) error("Missing native stack bar");
if (mountAuraButton(button(), stackLayout, () => <></>).ok) error("Expected a missing bar failure");

interface Capture { icon?: Texture; cleared?: boolean; reject?: boolean }
let renders = 0;
function art(aura: AuraButtonRegions, current: () => Capture) {
    renders++;
    return <>
        <Parts.Icon aura={aura} width={width} height={20} ref={texture => {
            if (texture === undefined) current().cleared = true;
            else if (current().reject) error("rejected icon");
            else current().icon = texture;
        }} />
        <Parts.Cooldown aura={aura} />
        <Parts.Stacks aura={aura} />
        <Parts.Duration aura={aura} />
    </>;
}
const prepared = prepareAuraButton<Capture>(layout, art);
const first = button();
const before: Capture = {};
function apply(owner: AuraButton, target: Capture) {
    const result = prepared(owner, target);
    if (!result.ok) error(result.reason);
    if (!target.cleared) error("Native ownership requires cleared refs");
    verify(owner, target.icon, width.value);
}
apply(first, before);
width.value = 19;
const rejected = prepared(button(), { reject: true });
if (rejected.ok || !rejected.reason.includes("rejected icon")) error("Must propagate ref failures");
apply(button(), {});
verify(first, before.icon, 17);
if (renders !== 1) error("Expected one passive template across buttons");

let queried = 0;
const withNode = prepareAuraButton<Capture>(layout, (aura, current) => {
    queried++;
    return <>
        <Parts.Icon aura={aura} width={20} height={20} nodeRef={node => {
            if (node?.native !== undefined) current().icon = node.native;
        }} />
        <Parts.Stacks aura={aura} />
        <Parts.Duration aura={aura} />
    </>;
});
const a: Capture = {}, b: Capture = {};
const mountedA = withNode(button(), a);
if (!mountedA.ok) error(mountedA.reason);
const mountedB = withNode(button(), b);
if (!mountedB.ok) error(mountedB.reason);
if (queried !== 2) error("Logical nodes must mount afresh");
if (a.icon === undefined || b.icon === undefined || a.icon === b.icon) error("Logical nodes must have independent regions");

const original = Parts.Icon;
let calls = 0;
const regions: AuraButtonRegions = { icon: () => {}, count: () => {}, duration: () => {}, cooldown: () => {} };
function replacement(input: Parameters<typeof original>[0]) {
    calls++;
    return original(input);
}
const local: typeof Parts = { ...Parts, Icon: replacement };
const localTree: UIElement = <local.Icon aura={regions} />;
Parts.Icon = replacement;
const replaced: UIElement = <Parts.Icon aura={regions} />;
Parts.Icon = original;
if (calls !== 2 || localTree.kind !== "texture" || replaced.kind !== "texture") error("Shadowed SDK members must run");
const borrowed = { aura: regions, width: 18 };
const spread: UIElement = <Parts.Icon {...borrowed} key="one" />;
if (spread.key !== "one" || borrowed.aura !== regions) error("Spread and key fallback lost input");
let getterReads = 0;
const dynamic: UIElement = <Parts.Icon aura={regions} width={() => { getterReads++; return width.value; }} />;
if (dynamic.kind !== "texture" || typeof dynamic.props.width !== "object" || getterReads !== 0 ||
    dynamic.props.width.value !== 19) error("A getter must remain a lazy binding");
const styled: UIElement = <Parts.Icon aura={regions} className={{ className: "icon", opacity: 0.8 }} />;
if (styled.kind !== "texture" || styled.props.style?.opacity !== 0.8 ||
    styled.props.className !== "icon") error("The static path must resolve the style class");
const fast = () => <Parts.Icon aura={regions} width={18} />;
const regular = () => createElement(original, { aura: regions, width: 18 });
const direct = cost(fast);
const generic = cost(regular);
if (direct >= generic) error("Specialized JSX must allocate less than generic JSX");
const reuse = cost(() => apply(button(), {}));
const rebuild = cost(() => {
    const target: Capture = {};
    const owner = button();
    const result = mountAuraButton(owner, layout, aura => art(aura, () => target));
    if (!result.ok) error(result.reason);
    verify(owner, target.icon, width.value);
});
if (reuse >= rebuild) error("Reusing the static descriptor must reduce allocations");
const source = { bind: () => {}, suspended: ref(false) } as Parameters<typeof Parts.List>[0]["source"];
const listInput = { source };
Parts.List(listInput);
if (listInput.source !== source) error("A called component must preserve borrowed props");
const list = cost(() => <Parts.List source={source} />);
const oldList = cost(() => createElement(Parts.List, { source }));
const border = cost(() => <Parts.DispelBorder aura={regions} src="art" />);
const oldBorder = cost(() => createElement(Parts.DispelBorder, { aura: regions, src: "art" }));
if (list >= oldList || border >= oldBorder) error("Aura leaves must reduce allocations");
print("100 List " + oldList + " -> " + list + ", DispelBorder " + oldBorder + " -> " + border);

// G04 upper bound: even an ideal compiler emitting only literal descriptors
// must still bind the same regions to every distinct native button.
function fixed(aura: AuraButtonRegions) {
    return <>
        <Parts.Icon aura={aura} width={20} height={20} />
        <Parts.Stacks aura={aura} />
        <Parts.Duration aura={aura} />
        <Parts.Cooldown aura={aura} />
    </>;
}
function literal(aura: AuraButtonRegions): UIElement {
    return { kind: "fragment", props: {}, children: [
        { kind: "texture", props: { width: 20, height: 20, ref: aura.icon }, children: [] },
        { kind: "text", props: { value: "", ref: aura.count }, children: [] },
        { kind: "text", props: { value: "", ref: aura.duration }, children: [] },
        { kind: "cooldown", props: { ref: aura.cooldown }, children: [] },
    ] } as UIElement;
}
function mountCost(render: typeof fixed) {
    const init = prepareAuraButton(layout, render);
    return cost(() => {
        const owner = button();
        const result = init(owner, {});
        if (!result.ok) error(result.reason);
        verify(owner, (owner as AuraButton & { icon: Texture }).icon, 20);
    });
}
print("100 templates JSX / literal " + cost(() => fixed(regions)) + " / " + cost(() => literal(regions)));
print("100 warm mounts JSX / literal " + mountCost(fixed) + " / " + mountCost(literal as typeof fixed));
loadstring(`
Enum = { CustomAuraButtonDispelTypeTextureStyle = { PreserveAsset=1 } }
local methods = getmetatable(button()).__index
function methods:AddDispelTypeTexture(border) self.border=border end
function methods:CreateAnimationGroup()
    return { owner=self, SetLooping=function() end,
        CreateAnimation=function() return setmetatable({},{__index=function() return function() end end}) end }
end
bound=0
function methods:AddAuraShownAnimation(group)
    assert(group.owner==self.border and not self.group)
    self.group=group
    bound=bound+1
end
`)();
const pulse = prepareAuraAnimation(presets.flipbook({ columns: 4, rows: 4, frames: 16 }, 0.68));
const highlight = prepareAuraButton({ ...layout, icon: false, count: false, duration: false }, aura =>
    <Parts.DispelBorder aura={aura} width={20} height={20} src="art" shownAnimation={pulse} />);
for (let i = 0; i < 40; i++) {
    const mounted = highlight(button(), {});
    if (!mounted.ok) error(mounted.reason);
}
configureAnimations({ motion: () => "reduced" });
const still = highlight(button(), {});
if (!still.ok) error(still.reason);
loadstring("assert(bound==40)")();
configureAnimations({});
scope.dispose();
print("Lua 5.1 KiB / 100: generic " + generic + ", direct " + direct + ", one-shot " + rebuild + ", prepared " + reuse);
