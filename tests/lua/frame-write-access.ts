import type { Frame } from "../../wow/frames";
import { canWriteRegion, isCombatLocked, isProtectedRegion, isUnprotectedRegion } from "../../wow/frame-access";
import { fillNativeRegion } from "../../wow/native-placement";
import { setAuraFollowerCeiling } from "../../wow/aura-follower";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, code: string): (this: void) => void;

type RegionMode = "plain" | "protected" | "forbidden" | "secret";
declare function setLockdown(this: void, state: boolean | "secret"): void;
declare function makeRegion(this: void, mode: RegionMode): Frame;
declare function clampMatches(this: void, frame: Frame, enabled: boolean, top: number): boolean;

loadstring(`
    local lockdown, secret = false, {}
    function issecretvalue(value) return value == secret end
    function InCombatLockdown() return lockdown end
    function setLockdown(value)
        if value == "secret" then lockdown = secret else lockdown = value end
    end
    function makeRegion(mode)
        return {
            IsForbidden = function() return mode == "forbidden" end,
            IsProtected = function()
                if mode == "secret" then return secret, false end
                return mode == "protected", false
            end,
            SetClampedToScreen = function(self, enabled) self.clamped = enabled end,
            SetClampRectInsets = function(self, left, right, top, bottom)
                self.insets = { left, right, top, bottom }
            end,
        }
    end
    function clampMatches(frame, enabled, top)
        local insets = frame.insets
        return frame.clamped == enabled and insets[1] == 0 and insets[2] == 0 and insets[3] == top and insets[4] == top
    end
`)();

let checks = 0;
function check(condition: boolean, message: string) {
    checks++;
    if (!condition) error(message);
}

const plain = makeRegion("plain");
const guarded = makeRegion("protected");
const forbidden = makeRegion("forbidden");
const opaque = makeRegion("secret");

check(isUnprotectedRegion(plain), "A readable unprotected region is unprotected");
check(!isUnprotectedRegion(guarded), "A protected region is not unprotected");
check(!isUnprotectedRegion(forbidden), "A forbidden region is not unprotected");
check(!isUnprotectedRegion(opaque), "Unreadable protection counts as protected");
check(!isUnprotectedRegion(undefined), "A missing region is not unprotected");
check(isProtectedRegion(guarded), "A readable protected region is protected");
check(!isProtectedRegion(plain), "An unprotected region is not protected");
check(!isProtectedRegion(forbidden), "A forbidden region is not confirmed protected");
check(!isProtectedRegion(opaque), "Unreadable protection is not confirmed protected");

setLockdown(false);
check(!isCombatLocked(), "Lockdown is off outside combat");
check(canWriteRegion(plain) && canWriteRegion(guarded), "Any accessible region is writable outside combat");
check(!canWriteRegion(forbidden), "A forbidden region is never writable");
check(!canWriteRegion(undefined), "A missing region is never writable");

setLockdown(true);
check(isCombatLocked(), "Lockdown is on in combat");
check(canWriteRegion(plain), "An unprotected region stays writable in combat");
check(!canWriteRegion(guarded), "A protected region waits for combat to end");
check(!canWriteRegion(opaque), "Unreadable protection waits for combat to end");
check(setAuraFollowerCeiling(plain, 240).ok && clampMatches(plain, true, 240), "A writable carrier translates its clamp rect up in combat");
check(!setAuraFollowerCeiling(guarded, 240).ok, "A protected carrier cannot change its clamp in combat");
check(!setAuraFollowerCeiling(plain, -1).ok && clampMatches(plain, true, 240), "Invalid ceiling leaves an applied clamp intact");
check(setAuraFollowerCeiling(plain).ok && clampMatches(plain, false, 0), "Releasing a ceiling disables the clamp and clears its insets");

setLockdown("secret");
check(isCombatLocked(), "Unreadable lockdown counts as locked");
check(canWriteRegion(plain), "An unprotected region is writable while lockdown is unreadable");
check(!canWriteRegion(guarded), "A protected region is not writable while lockdown is unreadable");

const filled: { target?: unknown } = {};
const host = makeRegion("plain");
fillNativeRegion({ SetAllPoints: (_self: object, target: unknown) => { filled.target = target; } } as never, host);
check(filled.target === host, "fillNativeRegion anchors the region to its target");

print("frame-write-access: " + checks + " checks passed");
