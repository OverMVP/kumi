import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { canAccessRegion } from "./frame-access";
import type { Frame } from "./frames";
import { frameStrata as strata, maximumFrameLevel } from "./frame-layer";
import { api, isSecret, reveal } from "./native";
import { protect } from "./protect";

const maximumDepth = 13;

type LevelFrame = Pick<Frame, "GetChildren" | "GetFrameLevel" | "GetParent" | "IsForbidden" | "IsProtected" | "SetFrameLevel">;
type Descendant = { frame: LevelFrame; parent: LevelFrame; level: number };

function unprotected(frame: LevelFrame): boolean {
    const [protectedState] = frame.IsProtected();
    return reveal(protectedState) === false;
}

function readStrata(frame: Frame): number {
    const value = reveal(frame.GetFrameStrata());
    return typeof value === "string" ? (strata as readonly string[] as OwnedReadonlyArray<string>).indexOf(value) : -1;
}

function collectLevels(parent: LevelFrame, levels: OwnedArray<Descendant>, depth: number): boolean {
    if (depth === maximumDepth) return true;
    const children = parent.GetChildren();
    for (const child of children) {
        if (!canAccessRegion(child) || !unprotected(child)) continue;
        const level = reveal(child.GetFrameLevel());
        if (level === undefined) return false;
        levels.push({ frame: child, parent, level });
        if (!collectLevels(child, levels, depth + 1)) return false;
    }
    return true;
}

function reparent(frame: Frame, parent: Frame): Result<void> {
    if (!canAccessRegion(frame) || !canAccessRegion(parent)) return fail("Frame or parent is inaccessible");
    const oldParent = frame.GetParent();
    if (isSecret(oldParent)) return fail("Frame parent is unreadable");
    if (oldParent === parent) return ok(undefined);
    if (frame === parent) return fail("A frame cannot be its own parent");

    const inCombat = api.InCombatLockdown();
    if (isSecret(inCombat)) return fail("Combat lockdown is unreadable");
    if (inCombat && (!unprotected(frame) || !unprotected(parent))) {
        return fail("Cannot reparent a protected frame in combat");
    }

    const frameStrata = readStrata(frame);
    const parentStrata = readStrata(parent);
    const levelBefore = reveal(frame.GetFrameLevel());
    const parentLevel = reveal(parent.GetFrameLevel());
    if (frameStrata < 0 || parentStrata < 0 || levelBefore === undefined || parentLevel === undefined) {
        return fail("Frame or parent layers are unreadable");
    }

    // Record levels before native SetParent, which can shift descendants on its own.
    const descendants = ownedArray<Descendant>();
    if (!collectLevels(frame, descendants, 0)) return fail("A descendant frame level is unreadable");

    frame.SetParent(parent);
    if (reveal(frame.GetParent()) !== parent) return fail("The client did not confirm the new frame parent");

    const targetStrata = Math.max(frameStrata, parentStrata);
    if (readStrata(frame) !== targetStrata) {
        frame.SetFrameStrata(strata[targetStrata]);
        if (readStrata(frame) !== targetStrata) return fail("The client did not apply the new frame strata");
    }

    let levelAfter = reveal(frame.GetFrameLevel());
    if (levelAfter !== undefined && levelAfter <= parentLevel) {
        frame.SetFrameLevel(parentLevel + 1);
        levelAfter = reveal(frame.GetFrameLevel());
    }
    if (levelAfter === undefined || levelAfter <= parentLevel) return fail("The client did not confirm the new frame level");

    const delta = levelAfter - levelBefore;
    for (const descendant of descendants) {
        const child = descendant.frame;
        if (!canAccessRegion(child) || !unprotected(child)) continue;
        if (reveal(child.GetParent()) !== descendant.parent) return fail("A descendant frame changed parent during reparenting");
        const level = reveal(child.GetFrameLevel());
        if (level === undefined) return fail("A descendant frame level is unreadable");
        const target = Math.max(0, Math.min(maximumFrameLevel, descendant.level + delta));
        if (level !== target) {
            child.SetFrameLevel(target);
            if (reveal(child.GetFrameLevel()) !== target) return fail("The client did not apply a descendant frame level");
        }
    }

    return ok(undefined);
}

/** Move a frame and preserve the relative levels of its accessible, unprotected descendants. */
export function reparentFrame(frame: Frame, parent: Frame): Result<void> {
    const result = protect(() => reparent(frame, parent));
    return result.ok ? result.value : result;
}
