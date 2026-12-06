import { ownedMap } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { canAccessRegion, canWriteRegion, isCombatLocked } from "./frame-access";
import type { Frame } from "./frames";
import { rawField } from "./lua-table";
import { reveal } from "./native";
import { readNativeSkinRegion } from "./native-window-skin";
import { protect } from "./protect";
import { finishProtectedRestore } from "./protected-layout";

type SetBaseAnchor = (this: Frame, target: Frame) => void;
type UpdateAnchors = (this: Frame) => void;

export interface NativeAlertContainerAnchor {
    /** Set the base of the native alert stack, or release it when no target is supplied. */
    set(this: void, target?: Frame): Result<boolean>;
}

interface AlertAnchorOwner {
    active(this: void): boolean;
    restore(this: void): Result<boolean>;
}

const owners = ownedMap<Frame, AlertAnchorOwner>();

/** Reposition an AlertContainerMixin stack without changing its queues, alerts or parent. */
export function createNativeAlertContainerAnchor(this: void, scope: RuntimeScope,
    container: Frame): Result<NativeAlertContainerAnchor | undefined> {
    if (!scope.isActive()) return fail("An alert container anchor requires an active scope");
    if (!canAccessRegion(container)) return ok(undefined);
    const setBaseAnchor = reveal(rawField<SetBaseAnchor>(container, "SetBaseAnchorFrame"));
    const updateAnchors = reveal(rawField<UpdateAnchors>(container, "UpdateAnchors"));
    if (typeof setBaseAnchor !== "function" || typeof updateAnchors !== "function") return ok(undefined);
    const stack = container as Frame & { SetBaseAnchorFrame: SetBaseAnchor; UpdateAnchors: UpdateAnchors };
    let original: Frame | undefined;
    let applied: Frame | undefined;
    let restoring = false;
    const owner: AlertAnchorOwner = { active: scope.isActive, restore };

    function current() {
        return readNativeSkinRegion("Frame", "baseAnchorFrame", stack);
    }

    function move(target: Frame): Result<void> {
        return protect(() => {
            stack.SetBaseAnchorFrame(target);
            stack.UpdateAnchors();
        });
    }

    function restore(this: void): Result<boolean> {
        if (original === undefined || applied === undefined) return ok(true);
        const base = current();
        if (base === undefined) return ok(false);
        if (base === applied || restoring && base === original) {
            if (isCombatLocked() || !canWriteRegion(stack)) return ok(false);
            restoring = true;
            const restored = base === original ? protect(() => stack.UpdateAnchors()) : move(original);
            if (!restored.ok) return restored;
        }
        original = undefined;
        applied = undefined;
        restoring = false;
        if (owners.get(stack) === owner) owners.delete(stack);
        return ok(true);
    }

    function set(this: void, target?: Frame): Result<boolean> {
        if (!scope.isActive()) return fail("The alert container anchor scope has been disposed");
        if (target === undefined) return restore();
        const previous = owners.get(stack);
        if (previous !== undefined && previous !== owner) {
            if (previous.active()) return ok(false);
            const restored = previous.restore();
            if (!restored.ok || !restored.value) return restored;
        }
        if (restoring) {
            const restored = restore();
            if (!restored.ok || !restored.value) return restored;
        }
        const base = current();
        if (base === undefined) return ok(false);
        if (base === target) return ok(true);
        if (applied !== undefined && base !== applied) return ok(false);
        // The native layout call can reposition other alerts in the same stack.
        if (isCombatLocked() || !canWriteRegion(stack) || !canWriteRegion(target)) return ok(false);
        const changed = move(target);
        if (!changed.ok) {
            if (current() === target) {
                const rolledBack = move(base);
                if (!rolledBack.ok) {
                    original ??= base;
                    applied = current() === target ? target : base;
                    restoring = applied === original;
                    owners.set(stack, owner);
                    return rolledBack;
                }
            }
            return changed;
        }
        original ??= base;
        applied = target;
        owners.set(stack, owner);
        return ok(true);
    }

    const cleanup = scope.onDispose(() => finishProtectedRestore(() => {
        const restored = restore();
        // The base can already be back in place when the native layout call fails.
        return !restored.ok && restoring && current() === original ? restore() : restored;
    }));
    return cleanup.ok ? ok({ set }) : cleanup;
}
