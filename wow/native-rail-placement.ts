import { ownedArray, ownedMap, ownedSet, type OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Result } from "../src/result";
import { canAccessRegion, canWriteRegion, readFrameScale } from "./frame-access";
import type { Button, Frame } from "./frames";
import { reveal } from "./native";
import { readStockButtonRail, type StockButtonRailKind, type StockRailButton } from "./native-button-rail";
import { createNativeControlPlacement, type NativeControlPlacement } from "./native-control-placement";
import { protect } from "./protect";

interface Destination {
    readonly view: Frame;
    invalidate(this: void): void;
}

function box(frame: Frame) {
    if (!canWriteRegion(frame)) return;
    const [left, bottom, width, height] = frame.GetRect();
    const x = reveal(left);
    const y = reveal(bottom);
    const w = reveal(width);
    const h = reveal(height);
    const scale = readFrameScale(frame);
    if (x === undefined || y === undefined || w === undefined || h === undefined || scale === undefined
        || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)
        || !Number.isFinite(scale) || w <= 0 || h <= 0 || scale <= 0) return;
    return { left: x * scale, top: (y + h) * scale, width: w, height: h, scale };
}

export function buttonFill(this: void, target: Frame): NativeControlPlacement {
    return { anchors: [
        { point: "TOPLEFT", target, relative: "TOPLEFT" },
        { point: "BOTTOMRIGHT", target, relative: "BOTTOMRIGHT" },
    ] };
}

/** Reposition selected members without dragging the rail's native anchor chain along with them. */
export function createNativeRailPlacement(this: void, kind: StockButtonRailKind) {
    const targets = ownedMap<Button, Destination>();
    const placedButtons = ownedSet<Button>();
    const pendingRelease = ownedSet<Button>();
    const placement = createNativeControlPlacement(region => canAccessRegion(region)
        && reveal(region.IsObjectType("Frame")) === true && canWriteRegion(region as Frame));
    let dirty = false;

    function invalidate(this: void) { dirty = true; }

    function refresh(): Result<boolean> {
        if (!dirty) return ok(true);
        const restored = placement.restore();
        if (!restored.ok || !restored.value) return restored;
        placedButtons.clear();
        if (targets.size === 0) {
            dirty = false;
            return ok(true);
        }
        const planned = protect(() => {
            const rail = readStockButtonRail(kind);
            if (rail === undefined) return;
            const original = box(rail.host);
            if (original === undefined) return;
            const plan = ownedArray<{ button: Button; geometry: NativeControlPlacement }>();
            for (const { button } of rail.buttons as OwnedReadonlyArray<StockRailButton>) {
                const target = targets.get(button);
                if (target !== undefined) {
                    if (!canWriteRegion(button) || !canWriteRegion(target.view)) return;
                    plan.push({ button, geometry: buttonFill(target.view) });
                } else {
                    const stock = box(button);
                    if (stock === undefined) return;
                    plan.push({ button, geometry: {
                        width: stock.width, height: stock.height,
                        anchors: [{ point: "TOPLEFT", target: rail.host, relative: "TOPLEFT",
                            x: (stock.left - original.left) / stock.scale, y: (stock.top - original.top) / stock.scale }],
                    } });
                }
            }
            return plan;
        });
        if (planned.ok && planned.value !== undefined) {
            for (const { button, geometry } of planned.value) {
                const applied = placement.place(button, geometry);
                if (!applied.ok || !applied.value) {
                    const rolledBack = placement.restore();
                    for (const [, target] of targets) target.invalidate();
                    return rolledBack.ok && rolledBack.value ? applied : rolledBack;
                }
            }
            for (const { button } of planned.value) {
                if (targets.has(button)) placedButtons.add(button);
            }
            for (const [button, target] of targets) {
                if (!placedButtons.has(button)) target.invalidate();
            }
            dirty = false;
            return ok(true);
        }
        for (const [, target] of targets) target.invalidate();
        return planned.ok ? ok(false) : planned;
    }

    function place(this: void, button: Button, view: Frame, onInvalidated: Destination["invalidate"]): Result<boolean> {
        if (targets.get(button)?.view !== view) {
            targets.set(button, { view, invalidate: onInvalidated });
            invalidate();
        }
        const refreshed = refresh();
        return refreshed.ok ? ok(refreshed.value && placedButtons.has(button)) : refreshed;
    }

    function release(this: void, button: Button): Result<boolean> {
        if (targets.delete(button)) pendingRelease.add(button);
        if (!pendingRelease.has(button)) return ok(true);
        const restored = placement.restore();
        if (!restored.ok || !restored.value) return restored;
        pendingRelease.delete(button);
        placedButtons.clear();
        if (targets.size === 0) {
            dirty = false;
            return ok(true);
        }
        // A stock relayout is optional when the rail is hidden or being edited. The released button is already restored.
        invalidate();
        const refreshed = refresh();
        return refreshed.ok ? ok(true) : refreshed;
    }

    return { invalidate, place, release };
}

const layouts: Partial<Record<StockButtonRailKind, ReturnType<typeof createNativeRailPlacement>>> = {};

export function stockRailLayout(this: void, kind: StockButtonRailKind) {
    return layouts[kind] ??= createNativeRailPlacement(kind);
}

// Custom layouts may touch unrelated protected frames. Only opt in our two
// stock rails, including siblings that share the same chain of anchors.
export function canPlaceStockRailInCombat(this: void, layout: object) {
    const kind = layout === layouts.micro ? "micro" : layout === layouts.bags ? "bags" : undefined;
    if (!kind) return false;
    const snapshot = readStockButtonRail(kind);
    if (!snapshot || !canWriteRegion(snapshot.host)) return false;
    for (const { button } of snapshot.buttons as OwnedReadonlyArray<StockRailButton>) {
        if (!canWriteRegion(button)) return false;
    }
    return true;
}
