import { mountModuleUi } from "../../src/module-ui";
import { createElement } from "../../src/elements";
import { installAppUi } from "../../wow/app-ui";
import { createEvents } from "../../wow/events";
import { createRuntime } from "../../src/runtime";
import type { FrameStep } from "../../src/frame-scheduler";
import { protect } from "../../wow/protect";
import { bindStockButton } from "../../wow/native-button";
import { MicroMenu, BagsBar } from "../../wow/native-menu-components";
import { Toolbar } from "kumi/ui";
import type { Button } from "../../wow/frames";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, code: string): (this: void) => void;
declare const socialSlot: Button;
declare const bagSlot: Button;
declare function lockToolbar(this: void, state: boolean): void;
declare function verifyDocked(this: void, docked: boolean, released?: boolean, stockArt?: boolean): void;

loadstring(`
local combat, frames, clicks = false, {}, 0
function GetTime() return 1 end
function GetPhysicalScreenSize() return 1920,1080 end
function InCombatLockdown() return combat end
function issecretvalue() return false end
function geterrorhandler() return error end
function hooksecurefunc(obj, name, hook)
    local f = obj[name]
    obj[name] = function(...) f(...); hook(...) end
end
local function click() clicks = clicks + 1 end
local methods = {}
function methods:IsForbidden() return false end
function methods:IsProtected() return self.native == true end
function methods:IsObjectType(k) return k == self.kind or (k == "Frame" and self.kind == "Button") end
function methods:GetParent() return self.parent end
function methods:IsVisible() return true end
function methods:IsShown() return true end
function methods:IsEnabled() return true end
function methods:GetButtonState() return "NORMAL" end
function methods:GetText() return "Friends" end
function methods:GetRect() return 0, 0, 32, 32 end
function methods:GetHeight() return 32 end
function methods:GetWidth() return 32 end
function methods:GetAlpha() return self.alpha or 1 end
function methods:SetAlpha(a) assert(not combat or not self.native); self.alpha = a end
function methods:GetScale() return 1 end
function methods:GetEffectiveScale() return 1 end
function methods:GetNumPoints() return #self.points end
function methods:GetPoint(i) return unpack(self.points[i]) end
function methods:SetPoint(...)
    assert(not combat or not self.native)
    table.insert(self.points, {...})
end
function methods:ClearAllPoints() assert(not combat or not self.native); self.points = {} end
function methods:SetFrameStrata(value) assert(value == "MEDIUM" and not self.native) end
function methods:SetClampedToScreen() end
function methods:Hide() self.hidden = true end
function methods:GetFrameStrata() return "MEDIUM" end
function methods:GetFrameLevel() return self.level end
function methods:SetFrameLevel(n) assert(not combat or not self.native); self.level = n end
function methods:GetRegions()
    if self.count then return self.count, self.border end
end
function methods:EnableMouse(state) self.mouse = state end
function methods:HasScript() return true end
function methods:GetScript(name) return self.scripts[name] end
function methods:SetScript(name, fn) self.scripts[name] = fn end
function methods:HookScript(name, fn) self.hooks[name] = fn end
function methods:RegisterEvent(name) self.events[name] = true; return true end
function methods:UnregisterEvent(name) self.events[name] = nil end
function methods:UnregisterAllEvents() self.events = {} end
function methods:SetText() end
function methods:SetButtonState() end
function CreateFrame(kind,name,parent)
    local obj = setmetatable({kind=kind, parent=parent, level=2, mouse=true, points={{"TOPLEFT",parent,"TOPLEFT",0,0}},
        scripts={OnClick=click}, hooks={}, events={}}, {__index=methods})
    table.insert(frames,obj)
    return obj
end
UIParent = CreateFrame("Frame")
MicroMenuContainer = CreateFrame("Frame", nil, UIParent)
MicroMenu = CreateFrame("Frame", nil, MicroMenuContainer)
BagsBar = CreateFrame("Frame", nil, UIParent)
SocialsMicroButton = CreateFrame("Button", nil, MicroMenu)
MainMenuBarBackpackButton = CreateFrame("Button", nil, BagsBar)
function MicroMenu:Layout()
    SocialsMicroButton:ClearAllPoints()
    SocialsMicroButton:SetPoint("TOPLEFT",MicroMenu,"TOPLEFT",0,0)
end
SocialsMicroButton.native = true
MainMenuBarBackpackButton.native = true
MainMenuBarBackpackButton.count = CreateFrame("FontString",nil,MainMenuBarBackpackButton)
MainMenuBarBackpackButton.border = CreateFrame("Texture",nil,MainMenuBarBackpackButton)
socialSlot = CreateFrame("Button", nil, UIParent)
bagSlot = CreateFrame("Button", nil, UIParent)
function lockToolbar(value)
    combat = value
    if not value then
        for _,frame in ipairs(frames) do
            if frame.events.PLAYER_REGEN_ENABLED then frame.scripts.OnEvent(frame,"PLAYER_REGEN_ENABLED") end
        end
    end
end
function verifyDocked(docked, released, stockArt)
    local before = clicks
    local function verify(stock,slot,host)
        assert(stock.parent == host and stock.mouse and not slot.mouse, "Native target retains input")
        assert(stock.scripts.OnClick == click and not stock.hooks.OnClick, "Click handler must stay native")
        assert(stock.points[1][2] == (docked and slot or host), "Unexpected native button anchor")
        if docked then assert(stock.level > slot.level, "Input must stay above the artwork") end
        if stock.count then
            local alpha = docked and not stockArt and 0 or 1
            assert(stock.count:GetAlpha() == alpha and stock.border:GetAlpha() == alpha, "Native count and border "..tostring(stock.count:GetAlpha()).."/"..tostring(stock.border:GetAlpha()).." wanted "..alpha)
        end
        if docked then
            stock.hooks.OnEnter(stock)
            assert(slot.hovered == (not released), "Hover must only reach the mounted JSX button")
            stock.hooks.OnLeave(stock)
            assert(not slot.hovered, "Native pointer leave must clear hover")
        end
        assert(stock:GetAlpha() == (docked and not stockArt and 0 or 1), "Stock art must stay masked through hover and restore on release")
        stock.scripts.OnClick(stock)
    end
    verify(SocialsMicroButton,socialSlot,MicroMenu)
    verify(MainMenuBarBackpackButton,bagSlot,BagsBar)
    assert(clicks == before + 2, "One action per native click")
end
`)();

let queued: FrameStep | undefined;
const session = createRuntime(() => () => {}, failure => error(String(failure.reason)), protect, {
    driver: { start(step) {
        queued = step;
        return () => { if (queued === step) queued = undefined; };
    } },
});
const addon = session.scope();
installAppUi(session, addon, createEvents(() => () => {}), {});
let owner = addon.fork();
function drain() {
    for (let i = 0; i < 16 && queued !== undefined; i++) {
        const step = queued;
        if (step() === undefined && queued === step) queued = undefined;
    }
    if (queued !== undefined) error("Native layout must settle");
}
function mount(stock: typeof MicroMenu.Social, slot: Button, stockArt = false) {
    const button = stockArt ? stock({slot: {width: 32, height: 32}}) : stock({ view: () => Toolbar.Item({ vertical: false, length: 32, thickness: 32 }) });
    const binding = button.props.nativeBinding;
    if (!binding) error("Expected a native button");
    const result = bindStockButton(slot, binding, owner, {
        needs: state => state === "hover",
        set: (state, active) => {
            if (state === "hover") (slot as Button & { hovered?: boolean }).hovered = active;
        },
    });
    if (result !== undefined) error(String(result.reason));
}
// Reload with combat already active. The visual shell must mount once without moving stock input.
lockToolbar(true);
let visual = 0, ordinary = 0;
const started = mountModuleUi("toolbar-reload", { views: [
    { combatMount: true, component: () => createElement("div", {
        ref: frame => { visual += frame ? 1 : -1; },
    }) },
    { combatUpdates: true, component: () => createElement("div", {
        ref: frame => { ordinary += frame ? 1 : -1; },
    }) },
] }, owner);
if (!started.ok) error(started.reason);
drain();
function counts(now: number, deferred: number) {
    if (visual !== now || ordinary !== deferred) error("Unexpected visual and deferred mount counts");
}
counts(1, 0);
lockToolbar(false);
drain();
counts(1, 1);
mount(MicroMenu.Social, socialSlot);
mount(BagsBar.Backpack, bagSlot);
drain();
verifyDocked(true);
lockToolbar(true);
verifyDocked(true);
owner.dispose();
counts(1, 1);
verifyDocked(true, true);
lockToolbar(false);
drain();
verifyDocked(false);
counts(0, 0);
owner = addon.fork();
mount(MicroMenu.Social, socialSlot, true);
mount(BagsBar.Backpack, bagSlot, true);
drain();
verifyDocked(true, false, true);
owner.dispose();
drain();
verifyDocked(false);
// A combat reload can expose one writable rail while the other is still protected.
owner = addon.fork();
loadstring("SocialsMicroButton.native = false")();
lockToolbar(true);
mount(MicroMenu.Social, socialSlot);
mount(BagsBar.Backpack, bagSlot);
drain();
loadstring(`
assert(SocialsMicroButton.points[1][2] == socialSlot and SocialsMicroButton:GetAlpha() == 0)
assert(MainMenuBarBackpackButton.points[1][2] == BagsBar and MainMenuBarBackpackButton:GetAlpha() == 1)
MicroMenu:Layout()
`)();
drain();
loadstring("assert(SocialsMicroButton.points[1][2] == socialSlot, 'Late Blizzard layout displaced the toolbar')")();
lockToolbar(false);
drain();
verifyDocked(true);
owner.dispose();
drain();
verifyDocked(false);
addon.dispose();
