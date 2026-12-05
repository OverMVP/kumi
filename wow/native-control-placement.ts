import { ownedArray, ownedMap, ownedSet, type OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Result } from "../src/result";
import { canWriteRegion, readFrameHeight, readFrameWidth } from "./frame-access";
import type { Frame, Texture } from "./frames";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { captureNativeAnchors, restoreNativeAnchors, type NativeAnchor } from "./native-placement";
import { protect } from "./protect";

type ControlAnchor = NativeAnchor & { readonly target: Frame };

export interface NativeControlPlacement {
    readonly width?: number;
    readonly height?: number;
    readonly anchor?: ControlAnchor;
    readonly anchors?: readonly ControlAnchor[];
}

type ControlRegion = Frame | Texture;

interface Geometry {
    readonly width: number;
    readonly height: number;
    readonly anchors: readonly NativeAnchor[];
}

interface Placement {
    readonly original: Geometry;
    readonly applied: Omit<NativeControlPlacement, "anchor">;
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

function sameAnchor(current: NativeAnchor, wanted: NativeAnchor) {
    return current.point === wanted.point && current.target === wanted.target &&
        (current.relative ?? current.point) === (wanted.relative ?? wanted.point) &&
        sameNumber(current.x ?? 0, wanted.x ?? 0) && sameNumber(current.y ?? 0, wanted.y ?? 0);
}

function sameAnchors(current: readonly NativeAnchor[], wanted: readonly NativeAnchor[]) {
    const anchors = current as OwnedReadonlyArray<NativeAnchor>;
    const expected = wanted as OwnedReadonlyArray<NativeAnchor>;
    if (anchors.length !== expected.length) return false;
    for (let index = 0; index < anchors.length; index++) {
        if (!sameAnchor(anchors[index], expected[index])) return false;
    }
    return true;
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
            if (anchor !== undefined && placement.anchors !== undefined) return ok(false);
            const requested = (anchor === undefined ? placement.anchors : [anchor]) as OwnedReadonlyArray<ControlAnchor> | undefined;
            let anchors: OwnedReadonlyArray<ControlAnchor> | undefined;
            if (requested !== undefined) {
                if (requested.length === 0) return ok(false);
                const snapshot = ownedArray<ControlAnchor>();
                const points = ownedSet<NativeAnchor["point"]>();
                for (const point of requested) {
                    if (points.has(point.point) || control === point.target || !canWriteRegion(point.target)
                        || !Number.isFinite(point.x ?? 0) || !Number.isFinite(point.y ?? 0)) return ok(false);
                    points.add(point.point);
                    snapshot.push({ point: point.point, target: point.target, relative: point.relative, x: point.x, y: point.y });
                }
                anchors = snapshot;
            }
            const current = readGeometry(control);
            if (current === undefined) return ok(false);
            const sameWidth = width === undefined || sameNumber(current.width, width);
            const sameHeight = height === undefined || sameNumber(current.height, height);
            const samePoint = anchors === undefined || sameAnchors(current.anchors, anchors);
            const prior = placements.get(control);
            if (prior === undefined && sameWidth && sameHeight && samePoint) return ok(true);
            const old = prior?.applied;
            const ownsWidth = old?.width !== undefined && sameNumber(current.width, old.width);
            const ownsHeight = old?.height !== undefined && sameNumber(current.height, old.height);
            const ownsAnchor = old?.anchors !== undefined && sameAnchors(current.anchors, old.anchors);
            const original = prior === undefined ? current : {
                width: ownsWidth ? prior.original.width : current.width,
                height: ownsHeight ? prior.original.height : current.height,
                anchors: ownsAnchor ? prior.original.anchors : current.anchors,
            };
            const appliedGeometry = writeGeometry(control, current, samePoint ? undefined : anchors,
                width ?? current.width, height ?? current.height);
            if (!appliedGeometry.ok) return appliedGeometry;
            const applied = {
                width: !sameWidth ? width : ownsWidth ? old?.width : undefined,
                height: !sameHeight ? height : ownsHeight ? old?.height : undefined,
                anchors: !samePoint ? anchors : ownsAnchor ? old?.anchors : undefined,
            };
            if (applied.width === undefined && applied.height === undefined && applied.anchors === undefined) {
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
            const anchors = applied.anchors !== undefined && sameAnchors(current.anchors, applied.anchors) ? original.anchors : undefined;
            const restored = writeGeometry(control, current, anchors, width, height);
            if (!restored.ok) return restored;
            setRawField(owners, control, undefined);
            placements.delete(control);
        }
        return ok(complete);
    }
    return { place, restore };
}
