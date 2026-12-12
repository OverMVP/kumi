import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { canAccessRegion } from "./frame-access";
import type { Frame } from "./frames";
import { frameStrata as strata, maximumFrameLevel } from "./frame-layer";
import { isNativeRelativeRoot } from "./layout-view";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { api, isSecret, reveal, type SecretValue } from "./native";
import { protect, protectNative } from "./protect";

const maximumDepth = 13;
const nameplateHomes = weakKeys({});

type LevelFrame = Pick<Frame, "GetChildren" | "GetFrameLevel" | "GetParent" | "IsForbidden" | "IsProtected" | "SetFrameLevel">;
type Descendant = { frame: LevelFrame; parent: LevelFrame; level: number };

function unprotected(frame: LevelFrame): boolean {
    const [protectedState] = frame.IsProtected();
    return reveal(protectedState) === false;
}

function readableUnprotected<Native extends LevelFrame>(frame: Native | SecretValue<Native> | undefined): frame is Native {
    const [read, available] = protectNative(() => canAccessRegion(frame) && unprotected(frame));
    return read && available === true;
}

function readStrata(frame: Frame): number {
    const value = reveal(frame.GetFrameStrata());
    return typeof value === "string" ? (strata as readonly string[] as OwnedReadonlyArray<string>).indexOf(value) : -1;
}

function collectLevels(parent: LevelFrame, levels: OwnedArray<Descendant>, depth: number): boolean {
    if (depth === maximumDepth) return true;
    const children = parent.GetChildren();
    for (const child of children) {
        // Native descendants can restrict protection reads even when IsForbidden was false.
        if (!readableUnprotected(child)) continue;
        const level = reveal(child.GetFrameLevel());
        if (level === undefined) return false;
        levels.push({ frame: child, parent, level });
        if (!collectLevels(child, levels, depth + 1)) return false;
    }
    return true;
}

function reparent(frame: Frame, parent: Frame, nameplateCarrier = false): Result<void> {
    if (!canAccessRegion(frame) || !canAccessRegion(parent)) return fail("Frame or parent is inaccessible");
    const oldParent = frame.GetParent();
    if (isSecret(oldParent)) return fail("Frame parent is unreadable");
    if (oldParent === parent) return ok(undefined);
    if (frame === parent) return fail("A frame cannot be its own parent");

    const inCombat = api.InCombatLockdown();
    if (isSecret(inCombat)) return fail("Combat lockdown is unreadable");
    if (inCombat && (!readableUnprotected(frame) || (!nameplateCarrier && !readableUnprotected(parent)))) {
        return fail("Cannot reparent a protected or unreadable frame in combat");
    }

    const frameStrata = readStrata(frame);
    const parentStrata = readStrata(parent);
    const levelBefore = reveal(frame.GetFrameLevel());
    const parentLevel = reveal(parent.GetFrameLevel());
    if (frameStrata < 0 || parentStrata < 0 || levelBefore === undefined || parentLevel === undefined) {
        return fail("Frame or parent layers are unreadable");
    }

    // A flattened plate moves as a single render layer. Let SetParent shift its children
    // instead of snapshotting every icon, bar and label on each pool acquisition.
    const flattened = nameplateCarrier && reveal(frame.GetFlattensRenderLayers?.()) === true;
    const descendants = flattened ? undefined : ownedArray<Descendant>();
    if (descendants !== undefined && !collectLevels(frame, descendants, 0)) return fail("A descendant frame level is unreadable");

    frame.SetParent(parent);
    if (isNativeRelativeRoot(frame) && !readableUnprotected(frame)) {
        return fail("Kumi nameplate visual became inaccessible after reparenting");
    }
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

    if (descendants === undefined) return ok(undefined);
    const delta = levelAfter - levelBefore;
    for (const descendant of descendants) {
        const child = descendant.frame;
        if (!readableUnprotected(child)) continue;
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

/** Check whether a mounted addon-owned nameplate root can be reused. */
export function isNameplateVisualAvailable(this: void, frame: Frame): boolean {
    return isNativeRelativeRoot(frame) && readableUnprotected(frame);
}

/** Attach an addon-owned, unprotected visual to the current native carrier of a nameplate unit. */
export function attachNameplateVisual(this: void, frame: Frame, unit: string, carrier: Frame): Result<void> {
    const result = protect(() => {
        if (!isNameplateVisualAvailable(frame)) return fail("Kumi nameplate visual is inaccessible");
        const previous = reveal(frame.GetParent()) as Frame | undefined;
        if (previous === undefined) return fail("Nameplate visual has no readable previous parent");
        if (rawField(nameplateHomes, frame) === undefined) setRawField(nameplateHomes, frame, previous);
        const current = reveal(api.C_NamePlate.GetNamePlateForUnit(unit, false));
        if (current !== carrier) return fail("Nameplate carrier is unavailable");
        const moved = protect(() => reparent(frame, carrier, true));
        if (moved.ok && moved.value.ok) return moved.value;
        if (!isNameplateVisualAvailable(frame)) return fail("Kumi nameplate visual is inaccessible after reparenting");
        if (reveal(frame.GetParent()) !== previous) {
            const restored = reparent(frame, previous, true);
            if (!restored.ok) return restored;
        }
        return moved.ok ? moved.value : moved;
    });
    return result.ok ? result.value : result;
}

/** Unlink an inactive visual from its old nameplate so the client can recycle that carrier. */
export function parkNameplateVisual(this: void, frame: Frame): Result<void> {
    const result = protect(() => {
        if (!isNameplateVisualAvailable(frame)) return fail("Nameplate visual is inaccessible");
        const home = reveal(rawField<Frame>(nameplateHomes, frame));
        if (home === undefined) return ok(undefined);
        if (!readableUnprotected(home)) return fail("Nameplate visual pool is inaccessible");
        const previous = reveal(frame.GetParent());
        if (previous === undefined) return fail("Nameplate visual has no readable parent");
        frame.ClearAllPoints();
        if (previous !== home) frame.SetParent(home);
        if (reveal(frame.GetParent()) !== home || !isNameplateVisualAvailable(frame)) {
            return fail("The client did not return the nameplate visual to its pool");
        }
        setRawField(nameplateHomes, frame, undefined);
        return ok(undefined);
    });
    return result.ok ? result.value : result;
}
