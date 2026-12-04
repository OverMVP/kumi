import type { Anchor } from "../src/elements";
import { fail, ok, type Result } from "../src/result";
import type { AuraContainer } from "./aura-container";
import { canWriteRegion } from "./frame-access";
import { createFrame, type Frame, type FrameParent } from "./frames";
import { api, reveal } from "./native";
import { protect } from "./protect";

/** The template opts into Blizzard's untrusted-layout aspect at construction. */
export function createAuraFollowerFrame(this: void, parent: FrameParent): Frame {
    const created = protect(() => createFrame("Frame", undefined, parent, "DisableUntrustedLayoutScriptsTemplate"));
    return created.ok ? created.value : createFrame("Frame", undefined, parent);
}

/** Follow the native bottom edge, or use the authored parent-relative anchor on older clients. */
export function anchorAuraFollower(this: void, frame: Frame, container: AuraContainer | undefined, gap: number, fallback: Anchor): Result<"native" | "fallback"> {
    if (reveal(api.InCombatLockdown()) !== false) return fail("Aura follower placement requires an unlocked client");
    if (!Number.isFinite(gap) || gap < 0) return fail("Invalid aura follower gap");
    if (container !== undefined) {
        const followed = protect(() => {
            frame.ClearAllPoints();
            frame.SetPoint("TOPLEFT", container.frame, "BOTTOMLEFT", 0, -gap);
        });
        if (followed.ok) return ok("native");
    }
    return protect(() => {
        const parent = reveal(frame.GetParent()) as FrameParent | undefined;
        if (parent === undefined || parent === null) throw new Error("Aura follower has no readable parent");
        frame.ClearAllPoints();
        frame.SetPoint(fallback.point, parent, fallback.point, fallback.x ?? 0, fallback.y ?? 0);
        return "fallback" as const;
    });
}

/** Limit an owned, one-unit-square aura follower child in its local coordinate units. */
export function setAuraFollowerCeiling(this: void, frame: Frame, topInset?: number): Result<void> {
    if (!canWriteRegion(frame)) return fail("Aura follower clamp requires a writable frame");
    if (topInset !== undefined && (!Number.isFinite(topInset) || topInset < 0)) return fail("Invalid aura follower ceiling");
    return protect(() => {
        if (topInset === undefined) {
            frame.SetClampedToScreen(false);
            frame.SetClampRectInsets(0, 0, 0, 0);
            return;
        }
        // Move the clamp rect up without expanding it, so any correction moves the follower down.
        frame.SetClampRectInsets(0, 0, topInset, topInset);
        frame.SetClampedToScreen(true);
    });
}
