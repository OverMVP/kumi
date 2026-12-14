import { ownedArray, ownedMap, ownedSet, type OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Result } from "../src/result";
import {
    canWriteRegion,
    isCombatLocked,
    readFrameHeight,
    readFrameLocalScale,
    readFrameShown,
    readFrameWidth,
} from "./frame-access";
import type { FontString, Frame, Texture } from "./frames";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { anchorNativeRegion, captureNativeAnchors, restoreNativeAnchors, type NativeAnchor } from "./native-placement";
import { protect, protectResult } from "./protect";

type ControlAnchor = NativeAnchor & { readonly target: Frame };

export interface NativeControlPlacement {
    readonly width?: number;
    readonly height?: number;
    /** A frame's local scale. */
    readonly scale?: number;
    readonly anchor?: ControlAnchor;
    readonly anchors?: readonly ControlAnchor[];
    readonly existingAnchor?: ControlAnchor;
    /** "deferReflow" resizes a writable panel in combat. Retry place after combat to reflow its neighbours. */
    readonly managedPanel?: true | "deferReflow";
}

type ControlRegion = Frame | Texture | FontString;

interface Geometry {
    readonly width: number;
    readonly height: number;
    readonly scale?: number;
    readonly anchors: readonly NativeAnchor[];
}

interface Placement {
    readonly original: Geometry;
    readonly applied: Partial<Geometry>;
    readonly point?: NativeAnchor["point"];
    readonly panel?: Frame;
    panelUpdatePending: boolean;
}

type UpdatePanelLayout = (this: void, frame: Frame) => void;

const owners = weakKeys({});

function panelLayoutUpdate(
    panel: Frame | undefined,
    widthChanged: boolean,
): UpdatePanelLayout | "locked" | false | undefined {
    if (panel === undefined || !widthChanged) return;
    if (isCombatLocked()) return "locked";
    const shown = readFrameShown(panel);
    if (shown === false) return;
    if (shown !== true) return false;
    const update = reveal(rawField<UpdatePanelLayout>(api, "UpdateUIPanelPositions"));
    return typeof update === "function" ? update : false;
}

function readGeometry(control: ControlRegion, includeScale: boolean): Geometry | undefined {
    // A native label can use a zero explicit size to fit its text automatically.
    const label = reveal(control.IsObjectType("FontString")) === true;
    const width = label ? reveal(control.GetWidth(true)) : readFrameWidth(control);
    const height = label ? reveal(control.GetHeight(true)) : readFrameHeight(control);
    if (width === undefined || height === undefined || !Number.isFinite(width) || !Number.isFinite(height)) return;
    const scale =
        includeScale && reveal(control.IsObjectType("Frame")) === true
            ? readFrameLocalScale(control as Frame)
            : undefined;
    if (includeScale && (scale === undefined || !Number.isFinite(scale) || scale <= 0)) return;
    const anchors = captureNativeAnchors(control);
    if (anchors !== undefined) return { width, height, scale, anchors };
}

function sameNumber(left: number, right: number, tolerance = 0.02) {
    return Math.abs(left - right) < tolerance;
}

function sameAnchor(current: NativeAnchor, wanted: NativeAnchor) {
    return (
        current.point === wanted.point &&
        current.target === wanted.target &&
        (current.relative ?? current.point) === (wanted.relative ?? wanted.point) &&
        sameNumber(current.x ?? 0, wanted.x ?? 0) &&
        sameNumber(current.y ?? 0, wanted.y ?? 0)
    );
}

// Common equipment layout: one full anchor, no partial ownership or pending panel reflow.
// Check the live region too, since Blizzard can move or resize it between skin passes.
function matchesSingle(control: ControlRegion, prior: Placement, anchor: ControlAnchor, width: number, height: number) {
    const applied = prior.applied;
    const anchors = applied.anchors as OwnedReadonlyArray<NativeAnchor> | undefined;
    if (
        prior.point !== undefined ||
        prior.panelUpdatePending ||
        applied.scale !== undefined ||
        applied.width !== width ||
        applied.height !== height ||
        anchors === undefined ||
        anchors.length !== 1 ||
        !sameAnchor(anchors[0], anchor) ||
        !canWriteRegion(anchor.target) ||
        reveal(control.IsObjectType("FontString")) !== false ||
        reveal(control.GetNumPoints()) !== 1
    )
        return false;
    const actualWidth = readFrameWidth(control),
        actualHeight = readFrameHeight(control);
    if (
        actualWidth === undefined ||
        actualHeight === undefined ||
        !sameNumber(actualWidth, width) ||
        !sameNumber(actualHeight, height)
    )
        return false;
    const [point, target, relative, x, y] = control.GetPoint(1);
    if (isSecret(point) || isSecret(target) || isSecret(relative) || isSecret(x) || isSecret(y)) return false;
    return (
        point === anchor.point &&
        target === anchor.target &&
        (relative ?? point) === (anchor.relative ?? anchor.point) &&
        sameNumber(reveal(x) ?? 0, anchor.x ?? 0) &&
        sameNumber(reveal(y) ?? 0, anchor.y ?? 0)
    );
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

function controlledAnchors(geometry: Geometry, point?: NativeAnchor["point"]): readonly NativeAnchor[] {
    if (point === undefined) return geometry.anchors;
    for (const anchor of geometry.anchors as OwnedReadonlyArray<NativeAnchor>) {
        if (anchor.point === point) return [anchor];
    }
    return [];
}

function writeAnchors(control: ControlRegion, anchors: readonly NativeAnchor[], singlePoint: boolean) {
    if (!singlePoint) {
        restoreNativeAnchors(control, anchors);
        return;
    }
    const anchor = (anchors as OwnedReadonlyArray<NativeAnchor>)[0];
    if (anchor.target === undefined && anchor.relative === undefined)
        anchorNativeRegion(control, anchor.point, anchor.x ?? 0, anchor.y ?? 0);
    else
        anchorNativeRegion(
            control,
            anchor.point,
            anchor.target,
            anchor.relative ?? anchor.point,
            anchor.x ?? 0,
            anchor.y ?? 0,
        );
}

function writeGeometry(
    control: ControlRegion,
    current: Geometry,
    anchors: readonly NativeAnchor[] | undefined,
    width: number,
    height: number,
    point?: NativeAnchor["point"],
    scale?: number,
): Result<void> {
    const changeWidth = !sameNumber(current.width, width);
    const changeHeight = !sameNumber(current.height, height);
    const written = protect(() => {
        if (scale !== undefined && current.scale !== undefined && !sameNumber(current.scale, scale, 0.0001))
            (control as Frame).SetScale(scale);
        if (anchors !== undefined) writeAnchors(control, anchors, point !== undefined);
        if (changeWidth && changeHeight) control.SetSize(width, height);
        else if (changeWidth) control.SetWidth(width);
        else if (changeHeight) control.SetHeight(height);
    });
    if (written.ok) return written;
    const rolledBack = protect(() => {
        if (scale !== undefined && current.scale !== undefined && !sameNumber(current.scale, scale, 0.0001))
            (control as Frame).SetScale(current.scale);
        if (anchors !== undefined) writeAnchors(control, controlledAnchors(current, point), point !== undefined);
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

    function applyPlacement(this: void, control: ControlRegion, placement: NativeControlPlacement): Result<boolean> {
        if (!canPlace(control)) return ok(false);
        const currentOwner = rawField(owners, control);
        if (currentOwner !== undefined && currentOwner !== owner) return ok(false);
        const { width, height, scale, anchor, existingAnchor } = placement;
        if (width !== undefined && (!Number.isFinite(width) || width <= 0)) return ok(false);
        if (height !== undefined && (!Number.isFinite(height) || height <= 0)) return ok(false);
        if (scale !== undefined && (!Number.isFinite(scale) || scale <= 0)) return ok(false);
        if (anchor !== undefined && placement.anchors !== undefined) return ok(false);
        if (existingAnchor !== undefined && (anchor !== undefined || placement.anchors !== undefined)) return ok(false);
        const single = anchor ?? existingAnchor;
        const prior = placements.get(control);
        if (
            prior !== undefined &&
            anchor !== undefined &&
            width !== undefined &&
            height !== undefined &&
            scale === undefined &&
            placement.managedPanel === undefined &&
            matchesSingle(control, prior, anchor, width, height)
        )
            return ok(true);
        const requested = placement.anchors as OwnedReadonlyArray<ControlAnchor> | undefined;
        let anchors: OwnedReadonlyArray<ControlAnchor> | undefined;
        if (single !== undefined) {
            // A single anchor cannot contain duplicate points. Still snapshot the caller's mutable offsets.
            if (
                control === single.target ||
                !canWriteRegion(single.target) ||
                !Number.isFinite(single.x ?? 0) ||
                !Number.isFinite(single.y ?? 0)
            )
                return ok(false);
            anchors = ownedArray<ControlAnchor>([
                { point: single.point, target: single.target, relative: single.relative, x: single.x, y: single.y },
            ]);
        } else if (requested !== undefined) {
            if (requested.length === 0) return ok(false);
            const snapshot = ownedArray<ControlAnchor>();
            const points = ownedSet<NativeAnchor["point"]>();
            for (const point of requested) {
                if (
                    points.has(point.point) ||
                    control === point.target ||
                    !canWriteRegion(point.target) ||
                    !Number.isFinite(point.x ?? 0) ||
                    !Number.isFinite(point.y ?? 0)
                )
                    return ok(false);
                points.add(point.point);
                snapshot.push({
                    point: point.point,
                    target: point.target,
                    relative: point.relative,
                    x: point.x,
                    y: point.y,
                });
            }
            anchors = snapshot;
        }
        const current = readGeometry(control, scale !== undefined || prior?.applied.scale !== undefined);
        if (current === undefined) return ok(false);
        const point = anchors === undefined ? prior?.point : existingAnchor?.point;
        if (prior?.applied.anchors !== undefined && prior.point !== point) return ok(false);
        const currentAnchors = controlledAnchors(current, point);
        if (existingAnchor !== undefined && (currentAnchors as OwnedReadonlyArray<NativeAnchor>).length !== 1)
            return ok(false);
        const sameWidth = width === undefined || sameNumber(current.width, width);
        const sameHeight = height === undefined || sameNumber(current.height, height);
        const sameScale =
            scale === undefined || (current.scale !== undefined && sameNumber(current.scale, scale, 0.0001));
        const samePoint = anchors === undefined || sameAnchors(currentAnchors, anchors);
        if (prior === undefined && sameWidth && sameHeight && samePoint && sameScale) return ok(true);
        let panel = prior?.panel;
        if (placement.managedPanel !== undefined && panel === undefined) {
            if (reveal(control.IsObjectType("Frame")) !== true) return ok(false);
            panel = control as Frame;
        }
        const updateLayout = panelLayoutUpdate(panel, !sameWidth || !sameScale || prior?.panelUpdatePending === true);
        if (updateLayout === false || (updateLayout === "locked" && placement.managedPanel !== "deferReflow"))
            return ok(false);
        const old = prior?.applied;
        const ownsWidth = old?.width !== undefined && sameNumber(current.width, old.width);
        const ownsHeight = old?.height !== undefined && sameNumber(current.height, old.height);
        const ownsScale =
            old?.scale !== undefined && current.scale !== undefined && sameNumber(current.scale, old.scale, 0.0001);
        const ownsAnchor = old?.anchors !== undefined && sameAnchors(currentAnchors, old.anchors);
        const original =
            prior === undefined && point === undefined
                ? current
                : {
                      width: ownsWidth && prior !== undefined ? prior.original.width : current.width,
                      height: ownsHeight && prior !== undefined ? prior.original.height : current.height,
                      scale: ownsScale && prior !== undefined ? prior.original.scale : current.scale,
                      anchors: ownsAnchor && prior !== undefined ? prior.original.anchors : currentAnchors,
                  };
        const appliedGeometry = writeGeometry(
            control,
            current,
            samePoint ? undefined : anchors,
            width ?? current.width,
            height ?? current.height,
            point,
            scale,
        );
        if (!appliedGeometry.ok) return appliedGeometry;
        const applied = {
            width: !sameWidth ? width : ownsWidth ? old?.width : undefined,
            height: !sameHeight ? height : ownsHeight ? old?.height : undefined,
            scale: !sameScale ? scale : ownsScale ? old?.scale : undefined,
            anchors: !samePoint ? anchors : ownsAnchor ? old?.anchors : undefined,
        };
        const lease: Placement = { original, applied, point, panel, panelUpdatePending: updateLayout !== undefined };
        if (
            applied.width === undefined &&
            applied.height === undefined &&
            applied.scale === undefined &&
            applied.anchors === undefined &&
            !lease.panelUpdatePending
        ) {
            placements.delete(control);
            setRawField(owners, control, undefined);
        } else {
            setRawField(owners, control, owner);
            placements.set(control, lease);
        }
        if (typeof updateLayout === "function" && panel !== undefined) {
            updateLayout(panel);
            lease.panelUpdatePending = false;
        }
        return ok(true);
    }

    function place(this: void, control: ControlRegion, placement: NativeControlPlacement): Result<boolean> {
        return protectResult(applyPlacement, control, placement);
    }

    function restore(this: void): Result<boolean> {
        let complete = true;
        for (const [control, lease] of placements) {
            const { original, applied, point, panel } = lease;
            if (!canPlace(control)) {
                complete = false;
                continue;
            }
            const current = readGeometry(control, applied.scale !== undefined);
            if (current === undefined) {
                complete = false;
                continue;
            }
            const width =
                applied.width !== undefined && sameNumber(current.width, applied.width)
                    ? original.width
                    : current.width;
            const height =
                applied.height !== undefined && sameNumber(current.height, applied.height)
                    ? original.height
                    : current.height;
            const scale =
                applied.scale !== undefined &&
                current.scale !== undefined &&
                sameNumber(current.scale, applied.scale, 0.0001)
                    ? original.scale
                    : undefined;
            const currentAnchors = controlledAnchors(current, point);
            const anchors =
                applied.anchors !== undefined && sameAnchors(currentAnchors, applied.anchors)
                    ? original.anchors
                    : undefined;
            const scaleChanged =
                scale !== undefined && current.scale !== undefined && !sameNumber(scale, current.scale, 0.0001);
            const updateLayout = panelLayoutUpdate(
                panel,
                !sameNumber(width, current.width) || scaleChanged || lease.panelUpdatePending,
            );
            if (updateLayout === false || updateLayout === "locked") {
                complete = false;
                continue;
            }
            const restored = writeGeometry(control, current, anchors, width, height, point, scale);
            if (!restored.ok) return restored;
            if (updateLayout !== undefined && panel !== undefined) {
                lease.panelUpdatePending = true;
                const updated = protect(() => updateLayout(panel));
                if (!updated.ok) return updated;
            }
            setRawField(owners, control, undefined);
            placements.delete(control);
        }
        return ok(complete);
    }
    return { place, restore };
}
