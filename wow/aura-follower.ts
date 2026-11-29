import type { Anchor } from "../src/elements";
import { fail, ok, type Result } from "../src/result";
import type { AuraContainer } from "./aura-container";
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
