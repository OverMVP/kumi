import { createRuntime } from "../../src/runtime";
import type { FrameMap } from "../../wow/frames";
import { mountRangeArt } from "../../wow/range-art";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, code: string): (this: void) => void;
declare const slider: FrameMap["Slider"];

loadstring(`
    function InCombatLockdown() return false end
    local methods = {}
    methods.__index = methods
    function methods:SetPoint(point, target, relative, x)
        self[point] = target
        if point == "CENTER" then self.offset = x end
    end
    function methods:SetSize(w, h) self.width = w self.height = h end
    function methods:SetAlpha(a) self.alpha = a end
    function methods:SetHeight(h) self.height = h end
    function methods:SetFrameLevel() end
    function methods:SetTexture() end
    function methods:Hide() self.shown = false end
    function methods:SetShown(shown) self.shown = shown end
    function CreateFrame(_, _, parent)
        local f = setmetatable({shown=true}, methods)
        table.insert(parent.children, f)
        return f
    end
    slider = {children={}, width=220, value=-22}
    function slider:GetFrameLevel() return 1 end
    function slider:IsForbidden() return false end
    function slider:IsProtected() return false end
    function slider:GetWidth() return self.width end
    function slider:GetMinMaxValues() return -500, 500 end
    function slider:GetValue() return self.value end
    function slider:CreateTexture() return setmetatable({}, methods) end
    function slider:GetThumbTexture() return self.native end
    -- A hidden parent has not laid out the native texture and no hover ever fires.
    function slider:SetThumbTexture(texture) self.native = texture end
    function slider:HasScript(name) return name == "OnSizeChanged" or name == "OnShow" end
    function slider:HookScript(name, callback) self[name] = callback end
    function checkArt(distance)
        local track, fill, thumb = unpack(slider.children)
        assert(thumb.CENTER == track and math.abs(thumb.offset - distance) < 0.001)
        assert(fill.LEFT == track and fill.RIGHT == thumb and fill.shown == (distance > 0))
    end
`)();

const scope = createRuntime(() => () => {}, undefined, protect).scope();
const art = mountRangeArt(slider, 16, scope);
if (!art.ok) error(art.reason);
const failure = art.value.installThumb(true);
if (failure) error(failure.reason);
loadstring("checkArt(204 * 0.478); slider.width=0; slider:OnSizeChanged(); checkArt(0)")();
loadstring("slider.width=220; slider.value=87; slider:OnShow(); checkArt(204 * 0.587)")();
loadstring("slider.value=-500")();
art.value.sync();
loadstring("checkArt(0); slider.value=500")();
art.value.sync();
loadstring("checkArt(204)")();
scope.dispose();
loadstring("slider.width=100; slider:OnSizeChanged(); assert(slider.children[3].offset == 204 and not slider.children[3].shown)")();
print("range-art: initial values, late geometry, hidden tab, endpoints and disposal passed");
