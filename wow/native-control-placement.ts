import { ownedMap, type OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Result } from "../src/result";
import { canWriteRegion, readFrameHeight, readFrameWidth } from "./frame-access";
import type { Frame, Texture } from "./frames";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { captureNativeAnchors, restoreNativeAnchors, type NativeAnchor } from "./native-placement";
import { protect } from "./protect";

export interface NativeControlPlacement {
    readonly width?: number;
    readonly height?: number;
    readonly anchor?: NativeAnchor & { readonly target: Frame };
}

type ControlRegion = Frame | Texture;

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

function readGeometry(control: ControlRegion): Geometry | undefined {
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

function writeGeometry(control: ControlRegion, current: Geometry, anchors: readonly NativeAnchor[] | undefined,
    width: number, height: number): Result<void> {
    const changeWidth = !sameNumber(current.width, width);
    const changeHeight = !sameNumber(current.height, height);
    const written = protect(() => {
        if (anchors !== undefined) restoreNativeAnchors(control, anchors);
        if (changeWidth && changeHeight) control.SetSize(width, height);
        else if (changeWidth) control.SetWidth(width);
        else if (changeHeight) control.SetHeight(height);
    });
    if (written.ok) return written;
    const rolledBack = protect(() => {
        if (anchors !== undefined) restoreNativeAnchors(control, current.anchors);
        if (changeWidth && changeHeight) control.SetSize(current.width, current.height);
        else if (changeWidth) control.SetWidth(current.width);
        else if (changeHeight) control.SetHeight(current.height);
    });
    return rolledBack.ok ? written : rolledBack;
}

/** Reposition a borrowed native control and compare its live geometry before restoring it. */
export function createNativeControlPlacement(this: void, canPlace: (this: void, region: ControlRegion) => boolean) {
    const owner = {};
    const placements = ownedMap<ControlRegion, Placement>();

    function place(this: void, control: ControlRegion, placement: NativeControlPlacement): Result<boolean> {
        const placed = protect(() => {
            if (!canPlace(control)) return ok(false);
            const currentOwner = rawField(owners, control);
            if (currentOwner !== undefined && currentOwner !== owner) return ok(false);
            const { width, height, anchor } = placement;
            if (width !== undefined && (!Number.isFinite(width) || width <= 0)) return ok(false);
            if (height !== undefined && (!Number.isFinite(height) || height <= 0)) return ok(false);
            if (anchor !== undefined && (control === anchor.target || !canWriteRegion(anchor.target)
                || !Number.isFinite(anchor.x ?? 0) || !Number.isFinite(anchor.y ?? 0))) return ok(false);
            const current = readGeometry(control);
            if (current === undefined) return ok(false);
            const sameWidth = width === undefined || sameNumber(current.width, width);
            const sameHeight = height === undefined || sameNumber(current.height, height);
            const samePoint = anchor === undefined || sameAnchor(current, anchor);
            const prior = placements.get(control);
            if (prior === undefined && sameWidth && sameHeight && samePoint) return ok(true);
            const old = prior?.applied;
            const ownsWidth = old?.width !== undefined && sameNumber(current.width, old.width);
            const ownsHeight = old?.height !== undefined && sameNumber(current.height, old.height);
            const ownsAnchor = old?.anchor !== undefined && sameAnchor(current, old.anchor);
            const original = prior === undefined ? current : {
                width: ownsWidth ? prior.original.width : current.width,
                height: ownsHeight ? prior.original.height : current.height,
                anchors: ownsAnchor ? prior.original.anchors : current.anchors,
            };
            const appliedGeometry = writeGeometry(control, current, anchor === undefined || samePoint ? undefined : [anchor],
                width ?? current.width, height ?? current.height);
            if (!appliedGeometry.ok) return appliedGeometry;
            const applied = {
                width: !sameWidth ? width : ownsWidth ? old?.width : undefined,
                height: !sameHeight ? height : ownsHeight ? old?.height : undefined,
                anchor: !samePoint ? anchor : ownsAnchor ? old?.anchor : undefined,
            };
            if (applied.width === undefined && applied.height === undefined && applied.anchor === undefined) {
                placements.delete(control);
                setRawField(owners, control, undefined);
            } else {
                setRawField(owners, control, owner);
                placements.set(control, { original, applied });
            }
            return ok(true);
        });
        return placed.ok ? placed.value : placed;
    }

    function restore(this: void): Result<boolean> {
        let complete = true;
        for (const [control, { original, applied }] of placements) {
            if (!canPlace(control)) {
                complete = false;
                continue;
            }
            const current = readGeometry(control);
            if (current === undefined) {
                complete = false;
                continue;
            }
            const width = applied.width !== undefined && sameNumber(current.width, applied.width) ? original.width : current.width;
            const height = applied.height !== undefined && sameNumber(current.height, applied.height) ? original.height : current.height;
            const anchors = applied.anchor !== undefined && sameAnchor(current, applied.anchor) ? original.anchors : undefined;
            const restored = writeGeometry(control, current, anchors, width, height);
            if (!restored.ok) return restored;
            setRawField(owners, control, undefined);
            placements.delete(control);
        }
        return ok(complete);
    }
    return { place, restore };
}
