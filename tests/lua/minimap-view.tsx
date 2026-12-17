import { createModuleContainer } from "../../src/module";
import { createRuntime } from "../../src/runtime";
import { mountNative } from "../../wow/view";
import { createElement } from "@kumi/core";
import { Minimap } from "kumi/ui";
import { protect, savedVariablesStorage, type Frame } from "@kumi/wow";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare const UIParent: Frame;

loadstring(`
    function IsLoggedIn() return true end
    function InCombatLockdown() return false end
    function GetCursorPosition() return 100,200 end
    TestDB = { ["minimap-launcher"]={direction={x=1,y=0}} }
    local methods = {}
    methods.__index = methods
    function methods:IsForbidden() return false end
    function methods:IsProtected() return false end
    function methods:GetParent() return self.parent end
    function methods:HasScript() return true end
    function methods:GetScript(name) return self[name] end
    function methods:SetScript(name, handler) self[name]=handler end
    function methods:HookScript(name, handler) self[name]=handler end
    function methods:GetWidth() return self.w end
    function methods:GetHeight() return self.h end
    function methods:SetWidth(w) self.w=w end
    function methods:SetHeight(h) self.h=h end
    function methods:SetSize(w,h) self.w=w self.h=h end
    function methods:SetFrameStrata(s) self.strata=s end
    function methods:GetEffectiveScale() return 1 end
    function methods:GetCenter() return 100,100 end
    function methods:ClearAllPoints() self.x=nil self.y=nil end
    function methods:SetPoint(at,parent,relative,x,y)
        assert(at=="CENTER" and parent==Minimap and relative=="CENTER")
        self.x=x self.y=y
    end
    function methods:RegisterForDrag(key) self.drag=key end
    function methods:RegisterForClicks(a,b) self.left=a self.right=b end
    function methods:Hide() self.hidden=true end
    function methods:EnableMouse() end
    function methods:IsShown() return not self.hidden end
    function methods:IsVisible() return not self.hidden end
    UIParent=setmetatable({},methods)
    Minimap=setmetatable({w=160,h=160},methods)
    GameTooltip = {}
    function GameTooltip:SetOwner(owner) self.owner=owner end
    function GameTooltip:GetOwner() return self.owner end
    function GameTooltip:SetText(text) self.text=text end
    function GameTooltip:Show() self.shown=true end
    function GameTooltip:Hide() self.shown=false end
    created=0
    function CreateFrame(kind,name,parent)
        assert(kind=="Button" and parent==Minimap, "unexpected wrapper or parent")
        created=created+1
        launcher=setmetatable({parent=parent},methods)
        return launcher
    end
`)();

const runtime = createRuntime(() => () => {}, failure => error(failure.reason), protect);
const scope = runtime.scope();
const modules = createModuleContainer(protect, { forkScope: scope.fork });
modules.stores.storage = (key, defaults) => savedVariablesStorage({ global: "TestDB", key, defaults: defaults as never });
let left = 0;
let right = 0;
function Launcher() {
    return <Minimap.Button width={30} height={30} draggable persistKey="launcher"
        tooltip={{ content: ["Left-click for Settings", "Right-click for HUD Layout"] }}
        onClick={() => { left++; }} onRightClick={() => { right++; }} />;
}
function mount() {
    const view = mountNative(UIParent, runtime, () => <Launcher />, { rootLayer: { strata: "HIGH" } });
    if (!view.ok) error(view.reason);
    return view.value;
}
const initial = mount();
loadstring(`
    assert(created==1 and launcher.x==80 and launcher.y==0 and launcher.w==30 and launcher.strata=="HIGH")
    assert(launcher.left=="LeftButtonUp" and launcher.right=="RightButtonUp")
    launcher:OnEnter()
    assert(GameTooltip.shown and GameTooltip.text=="Left-click for Settings"..string.char(10).."Right-click for HUD Layout")
    launcher:OnLeave()
    assert(not GameTooltip.shown)
    launcher:OnClick("LeftButton")
    launcher:OnClick("RightButton")
    launcher.parent=UIParent
    launcher:OnDragStart("LeftButton")
    assert(launcher.OnUpdate==nil)
    Minimap.w=200
    Minimap:OnSizeChanged()
    assert(launcher.x==80)
    launcher.parent=Minimap
    launcher:OnDragStart("LeftButton")
    assert(launcher.y==80 and TestDB["minimap-launcher"].direction.y==0)
    launcher:OnDragStop()
    assert(launcher.OnUpdate==nil)
`)();
if (left !== 1 || right !== 1) error("Incorrect launcher actions");
initial.dispose();
loadstring("assert(launcher.hidden and launcher.OnDragStart==nil and TestDB['minimap-launcher'].direction.y==100)")();
const again = mount();
loadstring("assert(created==2 and launcher.x==0 and launcher.y==80)")();
again.dispose();
const fixed = mountNative(UIParent, runtime, () => <Minimap.Button square inset={4} direction={{ x: 1, y: -1 }} />);
if (!fixed.ok) error(fixed.reason);
loadstring("assert(launcher.x==96 and launcher.y==-76 and launcher.drag==nil and launcher.OnUpdate==nil)")();
fixed.value.dispose();
scope.dispose();
print("minimap-view: native parent, single button, click routing, drag, persistence and docking passed");
