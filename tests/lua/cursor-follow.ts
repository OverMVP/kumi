import { followCursor } from "../../wow/cursor";
import type { Frame } from "../../wow/frames";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function cursorFrame(this: void): Frame;
declare function moveCursor(this: void, x: number, y: number): void;
declare function anchorWrites(this: void): number;
declare function correctAnchor(this: void, x: number, y: number): boolean;

loadstring(`
    local x, y = 200, 300
    local frame = { clamped = false, writes = 0 }
    UIParent = {}
    function InCombatLockdown() return false end
    function GetCursorPosition() return x, y end
    function frame:IsForbidden() return false end
    function frame:GetEffectiveScale() return 2 end
    function frame:IsClampedToScreen() return self.clamped end
    function frame:SetClampedToScreen(value) self.clamped = value end
    function frame:ClearAllPoints() self.x, self.y = nil, nil end
    function frame:SetPoint(point, root, relative, left, top)
        assert(point == "TOPLEFT" and root == UIParent and relative == "BOTTOMLEFT")
        self.x, self.y, self.writes = left, top, self.writes + 1
    end
    function frame:GetScript(kind) return self[kind] end
    function frame:SetScript(kind, callback) self[kind] = callback end
    function cursorFrame() return frame end
    function moveCursor(left, top)
        x, y = left, top
        if frame.OnUpdate then frame.OnUpdate(frame, 0.016) end
    end
    function anchorWrites() return frame.writes end
    function correctAnchor(left, top) return frame.x == left and frame.y == top end
`)();

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

const frame = cursorFrame();
const follower = followCursor(frame, 14, -5);
if (!follower.ok) error(follower.reason);
check(correctAnchor(114, 145) && frame.IsClampedToScreen(), "The indicator starts at the scaled pointer");
check(!followCursor(frame, 0, 0).ok, "Existing frame tick ownership is preserved");
moveCursor(200, 300);
check(anchorWrites() === 1, "A stationary cursor does not move its indicator again");
moveCursor(240, 260);
check(correctAnchor(134, 125) && anchorWrites() === 2, "Movement updates the indicator");
follower.value();
moveCursor(100, 200);
check(frame.GetScript("OnUpdate") === undefined && !frame.IsClampedToScreen() && anchorWrites() === 2,
    "Releasing the indicator removes its frame tick and restores clamping");
print("cursor-follow: initial placement, tracking and release passed");
