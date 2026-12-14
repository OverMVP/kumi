import type { RuntimeScope } from "../src";
import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { canAccessRegion } from "./frame-access";
import type { Frame } from "./frames";
import { reveal } from "./native";
import { hookSecureMethod } from "./native-hooks";
import { protect } from "./protect";

type AlphaRegion = Pick<Frame, "IsForbidden" | "IsIgnoringParentAlpha" | "SetIgnoreParentAlpha">;

export interface NameplateAlphaLayer {
    readonly frame: AlphaRegion;
    readonly independent: boolean;
}

interface LayerSnapshot extends NameplateAlphaLayer {
    readonly original: boolean;
}

export interface NameplateRootPaint {
    mute(this: void, exposed?: true): Result<void>;
    restore(this: void): Result<void>;
}

export function holdNameplateRoot(this: void, root: Frame, children: OwnedReadonlyArray<NameplateAlphaLayer>,
    scope: RuntimeScope, owns: (this: void) => boolean, lost: (this: void) => void): Result<NameplateRootPaint> {
    const snapshot = protect(() => {
        const alpha = reveal(root.GetAlpha());
        if (typeof alpha !== "number") return fail("Blizzard nameplate alpha is unreadable");
        const layers = ownedArray<LayerSnapshot>();
        for (const child of children) {
            if (!canAccessRegion(child.frame)) return fail("Blizzard nameplate layer is inaccessible");
            const original = reveal(child.frame.IsIgnoringParentAlpha());
            if (typeof original !== "boolean") return fail("Blizzard nameplate layer alpha inheritance is unreadable");
            layers.push({ frame: child.frame, independent: child.independent, original });
        }
        return ok({ alpha, layers });
    });
    if (!snapshot.ok) return snapshot;
    if (!snapshot.value.ok) return snapshot.value;
    const { layers } = snapshot.value.value;
    let restoredAlpha = snapshot.value.value.alpha;
    let held = false;
    let writing = false;
    let rootWritten = false;
    let repairQueued = false;
    const changed = ownedArray<LayerSnapshot>();

    function keepHidden(this: void): Result<void> {
        rootWritten = true;
        writing = true;
        const result = protect(() => {
            root.SetAlpha(0);
            return reveal(root.GetAlpha()) === 0;
        });
        writing = false;
        return result.ok && result.value ? ok(undefined) : fail("Blizzard refused nameplate opacity");
    }

    const hook = hookSecureMethod(root, "SetAlpha", (_root, requested) => {
        if (!held || writing) return;
        const alpha = reveal(requested);
        if (typeof alpha !== "number") return;
        restoredAlpha = alpha;
        if (alpha === 0 || !owns() || keepHidden().ok || repairQueued) return;
        repairQueued = true;
        scope.nextTick(() => {
            repairQueued = false;
            if (held) lost();
        }, "Next tick / plate opacity");
    }, scope);
    if (!hook.ok) return hook;
    const stopHolding = hook.value;

    function mute(this: void, exposed?: true): Result<void> {
        for (const layer of layers) {
            const result = protect(() => {
                const current = reveal(layer.frame.IsIgnoringParentAlpha());
                if (current === undefined || current === layer.independent) return current !== undefined;
                if (!changed.includes(layer)) changed.push(layer);
                layer.frame.SetIgnoreParentAlpha(layer.independent);
                return reveal(layer.frame.IsIgnoringParentAlpha()) === layer.independent;
            });
            if (!held && (!result.ok || !result.value)) return fail("Blizzard refused native layer opacity inheritance");
        }
        const read = protect(() => reveal(root.GetAlpha()));
        const alpha = read.ok ? read.value : undefined;
        if (held && alpha === undefined && exposed !== true) return ok(undefined);
        held = true;
        return alpha === 0 ? ok(undefined) : keepHidden();
    }

    function restore(this: void): Result<void> {
        held = false;
        stopHolding();
        let failure: Result<void> = ok(undefined);
        for (const layer of changed) {
            const result = protect(() => {
                if (reveal(layer.frame.IsIgnoringParentAlpha()) === layer.original) return true;
                layer.frame.SetIgnoreParentAlpha(layer.original);
                return reveal(layer.frame.IsIgnoringParentAlpha()) === layer.original;
            });
            if (!result.ok || !result.value) failure = fail("Cannot restore nameplate layer alpha inheritance");
        }
        if (rootWritten) {
            const result = protect(() => {
                const current = reveal(root.GetAlpha());
                if (current === undefined) return false;
                if (current !== 0 || current === restoredAlpha) return true;
                root.SetAlpha(restoredAlpha);
                return reveal(root.GetAlpha()) === restoredAlpha;
            });
            if (!result.ok || !result.value) return fail("Cannot restore Blizzard nameplate root opacity");
            rootWritten = false;
        }
        if (failure.ok) changed.length = 0;
        return failure;
    }

    return ok({ mute, restore });
}
