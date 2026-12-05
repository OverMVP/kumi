import { ownedMap, type OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Result } from "../src/result";
import { canWriteRegion, readFrameHeight, readFrameWidth } from "./frame-access";
import type { Frame } from "./frames";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { captureNativeAnchors, restoreNativeAnchors, type NativeAnchor } from "./native-placement";
import { protect } from "./protect";

export interface NativeControlPlacement {
    readonly width: number;
    readonly height: number;
    readonly anchor: NativeAnchor & { readonly target: Frame };
}

interface Geometry {
    readonly width: number;
    readonly height: number;
    readonly anchors: readonly NativeAnchor[];
}

interface Placement {
    readonly original: Geometry;
    readonly applied: NativeControlPlacement;
}

const owners = weakKeys({});

function readGeometry(control: Frame): Geometry | undefined {
    const width = readFrameWidth(control);
    const height = readFrameHeight(control);
    if (width === undefined || height === undefined || !Number.isFinite(width) || !Number.isFinite(height)) return;
    const anchors = captureNativeAnchors(control);
    if (anchors !== undefined) return { width, height, anchors };
}

function sameNumber(left: number, right: number) {
    return Math.abs(left - right) < 0.02;
}

function sameAnchor(geometry: Geometry, wanted: NativeAnchor) {
    const anchors = geometry.anchors as OwnedReadonlyArray<NativeAnchor>;
    if (anchors.length !== 1) return false;
    const current = anchors[0];
    return current.point === wanted.point && current.target === wanted.target &&
        (current.relative ?? current.point) === (wanted.relative ?? wanted.point) &&
        sameNumber(current.x ?? 0, wanted.x ?? 0) && sameNumber(current.y ?? 0, wanted.y ?? 0);
}

function writeGeometry(control: Frame, current: Geometry, anchors: readonly NativeAnchor[] | undefined,
    width: number, height: number): Result<void> {
    const resize = current.width !== width || current.height !== height;
    const written = protect(() => {
        if (anchors !== undefined) restoreNativeAnchors(control, anchors);
        if (resize) control.SetSize(width, height);
    });
    if (written.ok) return written;
    const rolledBack = protect(() => {
        if (anchors !== undefined) restoreNativeAnchors(control, current.anchors);
        if (resize) control.SetSize(current.width, current.height);
    });
    return rolledBack.ok ? written : rolledBack;
}

/** Reposition a borrowed native control and compare its live geometry before restoring it. */
export function createNativeControlPlacement(this: void) {
    const owner = {};
    const placements = ownedMap<Frame, Placement>();

    function place(this: void, control: Frame, applied: NativeControlPlacement): Result<boolean> {
        const placed = protect(() => {
            if (control === applied.anchor.target || !canWriteRegion(control) || !canWriteRegion(applied.anchor.target)) return ok(false);
            const currentOwner = rawField(owners, control);
            if (currentOwner !== undefined && currentOwner !== owner) return ok(false);
            const { width, height, anchor } = applied;
            if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return ok(false);
            if (!Number.isFinite(anchor.x ?? 0) || !Number.isFinite(anchor.y ?? 0)) return ok(false);
            const current = readGeometry(control);
            if (current === undefined) return ok(false);
            const sameSize = sameNumber(current.width, width) && sameNumber(current.height, height);
            const samePoint = sameAnchor(current, anchor);
            if (sameSize && samePoint) return ok(true);
            const prior = placements.get(control);
            const original = prior === undefined ? current : {
                width: sameNumber(current.width, prior.applied.width) ? prior.original.width : current.width,
                height: sameNumber(current.height, prior.applied.height) ? prior.original.height : current.height,
                anchors: sameAnchor(current, prior.applied.anchor) ? prior.original.anchors : current.anchors,
            };
            const appliedGeometry = writeGeometry(control, current, samePoint ? undefined : [anchor],
                sameSize ? current.width : width, sameSize ? current.height : height);
            if (!appliedGeometry.ok) return appliedGeometry;
            setRawField(owners, control, owner);
            placements.set(control, { original, applied });
            return ok(true);
        });
        return placed.ok ? placed.value : placed;
    }

    function restore(this: void): Result<boolean> {
        let complete = true;
        for (const [control, { original, applied }] of placements) {
            if (!canWriteRegion(control)) {
                complete = false;
                continue;
            }
            const current = readGeometry(control);
            if (current === undefined) {
                complete = false;
                continue;
            }
            const width = sameNumber(current.width, applied.width) ? original.width : current.width;
            const height = sameNumber(current.height, applied.height) ? original.height : current.height;
            const anchors = sameAnchor(current, applied.anchor) ? original.anchors : undefined;
            const restored = writeGeometry(control, current, anchors, width, height);
            if (!restored.ok) return restored;
            setRawField(owners, control, undefined);
            placements.delete(control);
        }
        return ok(complete);
    }
    return { place, restore };
}
