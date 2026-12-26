import { createDressingScene } from "../../wow/dressing-scene";
import type { Frame } from "../../wow/frames";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function parentFrame(this: void, level: number, secure?: boolean): Frame;
declare function lock(this: void, active: boolean): void;
declare function state(this: void): string;
declare function cameraTarget(this: void): number;
declare function wheelZoom(this: void, value: number): void;

function check(this: void, pass: boolean, text: string) {
    if (!pass) error(text);
}

loadstring(`
local forbidden, frames, actors, cameras, visible, parent, level, wheel = false, 0, 0, 0, false, nil, 0, 0
local view, drag, painted = 1, false, ""
local obj, actor, cam = {}, {}, {}
function InCombatLockdown() return forbidden end
function lock(value) forbidden = value end
function parentFrame(l, secure)
    return {
        IsForbidden = function() return false end, IsProtected = function() return secure or false end,
        GetFrameStrata = function() return l==20 and "FULLSCREEN_DIALOG" or "FULLSCREEN" end, GetFrameLevel = function() return l end,
    }
end
function state()
    return table.concat({frames, actors, cameras, tostring(visible), level, painted, wheel, tostring(drag)}, "|")
end
function cameraTarget() return view end
function CreateFrame(kind, name, p, template)
    assert(kind == "ModelScene" and template == "PanningModelSceneMixinTemplate")
    frames, parent, level = frames+1, p, p:GetFrameLevel()+1
    return obj
end
local strata = "FULLSCREEN"
function obj:GetFrameStrata() return strata end
function obj:SetFrameStrata(s) strata = s end
function checkLayer(s) assert(s == strata) end
function obj:GetFrameLevel() return level end
function obj:SetFrameLevel(l) level = l end
function obj:GetParent() return parent end
function obj:SetParent(p) parent = p end
function obj:GetChildren() end
function obj:ClearAllPoints() end
function obj:SetAllPoints(p) assert(parent == p) end
function obj:IsProtected() return false end
function obj:IsForbidden() return false end
function obj:EnableMouse(yes) assert(yes) end
function obj:EnableMouseWheel(yes) assert(yes) end
function obj:SetPropagateMouseClicks(yes) assert(not yes) end
function obj:SetPropagateMouseMotion(yes) assert(not yes) end
local allowOverlap = false
function obj:SetAllowOverlappedModels(allow) allowOverlap = allow end
function obj:TransitionToModelSceneID(id, mode, mod, force)
    assert(allowOverlap, "The preview must support overlapping character windows")
    assert(id==596 and mode==1 and mod==1 and force)
    actors, cameras = actors+1, cameras+1
end
function obj:GetActiveCamera() return cam end
function obj:GetPlayerActor() return actor end
function obj:OnMouseUp() drag=false end
function obj:OnMouseWheel(v) wheel=wheel+v end
function obj:ReleaseAllActors() actors=actors-1 end
function obj:ReleaseAllCameras() cameras=cameras-1 end
function obj:Show() visible=true end
function obj:Hide() visible=false end
function obj:HookScript(event, fn) assert(event=="OnMouseWheel"); self.onWheel=fn end
function wheelZoom(value) cam.zoom=value; obj.onWheel() end
function panCamera() cam.panningXOffset=44; cam.panningYOffset=-35 end
function checkPan() assert(cam.panningXOffset==0 and cam.panningYOffset==0) end
function cam:GetInterpolatedZoomDistance() return self.rendered or 10 end
function cam:GetDerivedZoomDistance() return self.zoom*10 end
function setDistance(distance) cam.rendered=distance end
function cam:GetMaxZoomDistance() return 8 end
function cam:SetMaxZoomDistance(n) assert(n==10) end
function cam:GetZoomPercent() return self.zoom or 1 end
function cam:GetYaw() return 0 end
function cam:GetPitch() return 0 end
function cam:SetZoomPercent(n) self.zoom=n end
function cam:SetYaw() end
function cam:SetPitch() end
function cam:GetTarget() return 0,0,view end
function cam:GetDerivedTarget() return 0,0,view+1-self.zoom end
function cam:SetTarget(x,y,z) view=z end
function actor:GetPosition() return 0,0,0 end
function actor:SetModelByUnit(who,sheathe,dress,hide,native)
    assert(who=="player" and not sheathe and dress and not hide and native)
    return true
end
function actor:Dress() painted="equipped" end
function actor:UndressSlot(slot) painted=painted.."-"..slot end
function actor:TryOn(link,hand)
    if link=="crash" then error("test") end
    if link=="pending" then return 3 end
    if link=="race" then return 1 end
    if link=="wrong" then return 2 end
    painted=painted.."+"..link..(hand or "")
    return 0
end
Enum = Enum or {}
Enum.ItemTryOnReason={Success=0,WrongRace=1,NotEquippable=2,DataPending=3}
C_PlayerInfo={GetAlternateFormInfo=function() return true,false end}
function ExtractHyperlinkString(link) return "a", "b", "exact" end
`)();

const dock = parentFrame(2);
const studio = parentFrame(20);
check(!createDressingScene(dock).ok, "Missing client facilities");
loadstring("CAMERA_TRANSITION_TYPE_IMMEDIATE=1 CAMERA_MODIFICATION_TYPE_DISCARD=1")();
lock(true);
check(!createDressingScene(parentFrame(1,true)).ok, "Protected parent in combat");
lock(false);
check(!createDressingScene(parentFrame(1,true)).ok, "Protected parent");
lock(true);
const made = createDressingScene(dock);
if (!made.ok) error(made.reason);
const scene = made.value;
const worn = scene.apply([{ link: "item:100", appearance: "look", hand: "MAINHANDSLOT" }, { hideSlot: 17 }]);
lock(false);
check(worn.ok && worn.value==="ready", "Exact outfit rejected");
const accepted="1|1|1|true|3|equipped+exactMAINHANDSLOT-17|0|false";
check(state()===accepted, "Exact appearance, weapon hand, hidden slot");
for (const link of ["pending","wrong","race"]) {
    const blocked=scene.apply([{link:"partial"},{link}]);
    check(blocked.ok && blocked.value===(link==="pending"?"pending":link==="wrong"?"rejected":"wrongRace"), "Try-on response");
    check(state()===accepted, "Revert partial outfit");
}
check(!scene.apply([{link:"partial"},{link:"crash"}]).ok && state() === accepted, "Restore after a failed native call");
lock(true);
check(!scene.attach(parentFrame(1,true)).ok, "Protected combat reparent");
check(scene.attach(studio).ok, "Unprotected combat reparent");
lock(false);
check(scene.attach(studio).ok && scene.zoom(2).ok, "Reparent or wheel");
check(scene.focus(0.1).ok && cameraTarget()<1 && scene.focus().ok && cameraTarget()===1, "Camera reset");
check(state()==="1|1|1|true|21|equipped+exactMAINHANDSLOT-17|2|false", "Recreated player or lost preview");
loadstring('checkLayer("FULLSCREEN_DIALOG")')();
check(scene.hide().ok && !scene.apply([]).ok, "Hidden scene still accepting previews");
check(scene.attach(dock).ok && scene.apply([]).ok, "Reopen");
loadstring('checkLayer("FULLSCREEN")')();
check(scene.dispose().ok && scene.dispose().ok && !scene.attach(dock).ok, "Disposal");
check(state()==="1|0|0|false|3|equipped|2|false", "Leaked scene resources");

let zoomAmount = -1;
const framed = createDressingScene(studio, {
    fullLengthScale: 0.8, lift: 0.1, onZoom: amount => { zoomAmount = amount; },
});
if (!framed.ok) error(framed.reason);
check(zoomAmount === 0 && Math.abs(cameraTarget() - 0.9) < 0.001, "Full-length framing");
loadstring("panCamera()")();
check(framed.value.focus(0.75).ok && zoomAmount > 0.5, "Focus updates the background");
loadstring("checkPan()")();
check(framed.value.readZoomProgress() === 0, "Start at the rendered distance");
loadstring("setDistance(7.25)")();
check(framed.value.readZoomProgress() === 0.5, "Track the camera between frames");
wheelZoom(1);
check(zoomAmount === 0 && Math.abs(cameraTarget() - 0.9) < 0.001, "Wheel restores full-length framing");
check(framed.value.readZoomProgress() === 0, "Reverse from the current view");
loadstring("setDistance(10)")();
check(framed.value.readZoomProgress() === 1, "Camera arrived");
check(framed.value.dispose().ok, "Dispose camera observer");
check(framed.value.readZoomProgress() === undefined, "Do not sample disposed cameras");
wheelZoom(0.4);
check(zoomAmount === 0, "Released view still sending zoom");
