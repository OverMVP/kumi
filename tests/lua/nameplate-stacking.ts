import type { NativeNameplate } from "../../wow/nameplate-host";
import { applyStackBounds, releaseStackBounds } from "../../wow/nameplate-stacking";

declare function loadstring(this: void, code: string): (this: void) => void;
declare function error(this: void, message: string): never;
declare function claim(this: void, unit: string, blocked?: boolean): NativeNameplate;

loadstring(`
local base, proxy, creates, writes = {}, nil, 0, 0
function InCombatLockdown() return true end
function base:IsForbidden() return false end
function base:IsProtected() return self.blocked == true end
function base:GetUnit() return self.unit end
function base:SetStackingBoundsFrame(frame)
    assert(self == base and frame == proxy and frame.extent)
    writes = writes + 1
end
function claim(unit, blocked)
    base.unit, base.blocked = unit, blocked
    return { unit = unit, base = base, stock = {} }
end
function CreateFrame(kind, name, parent)
    assert(parent == base and kind == "Frame")
    creates = creates + 1
    proxy = { IsForbidden = base.IsForbidden, IsProtected = base.IsProtected }
    function proxy:CreateTexture()
        return {
            SetColorTexture = function(_, r,g,b,a) assert(a == 0) end,
            SetAllPoints = function(_, frame) assert(frame == proxy) proxy.extent = true end
        }
    end
    function proxy:ClearAllPoints() self.full = false end
    function proxy:SetAllPoints(target) assert(target == base) self.full = true end
    function proxy:SetSize(w,h) assert(w == 170 and h == 56) end
    function proxy:SetPoint(p,t,r,x,y)
        assert(p == "CENTER" and t == base and r == "CENTER" and x == 0 and y == -2)
    end
    return proxy
end
function checkStack(count, full)
    assert(creates == 1 and writes == count and proxy.full == full)
end
`)();
declare function checkStack(this: void, count: number, full: boolean): void;
const bounds = { width: 170, height: 56, offsetY: -2 };
if (applyStackBounds(claim("nameplate1", true), bounds)) error("Protected carrier");
const first = claim("nameplate1");
if (!applyStackBounds(first, bounds) || !applyStackBounds(first, bounds)) error("First attachment");
checkStack(1, false);
const next = claim("nameplate2");
if (applyStackBounds(first, bounds) || !applyStackBounds(next, bounds)) error("Carrier reuse");
releaseStackBounds(first);
checkStack(2, false);
releaseStackBounds(next);
checkStack(2, true);
