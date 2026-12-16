import type { SimpleFrame } from "@kumi/wow-generated";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import type { Frame, FrameParent } from "./frames";
import { rawField } from "./lua-table";
import { isSecret, reveal } from "./native";
import { protect } from "./protect";

export type NativeAnchorPoint = Parameters<Frame["SetPoint"]>[0];
export type NativeAnchorRegion = Pick<Frame, "SetPoint">;
type ReadableAnchors = Pick<Frame, "GetNumPoints" | "GetPoint">;
type ExplicitAnchorRegion = Pick<SimpleFrame, "SetPoint">;
interface AnchorWriter {
    SetPoint(this: object, point: NativeAnchorPoint, x: number, y: number): void;
    SetPoint(this: object, point: NativeAnchorPoint, target?: FrameParent | string, relative?: NativeAnchorPoint, x?: number, y?: number): void;
}

export interface NativeAnchor {
    point: NativeAnchorPoint;
    target?: FrameParent | string;
    relative?: NativeAnchorPoint;
    x?: number;
    y?: number;
}

/** Set one anchor of a caller-owned native region without taking ownership of its other anchors. */
export function anchorNativeRegion(this: void, region: NativeAnchorRegion, point: NativeAnchorPoint, x: number, y: number): void;
export function anchorNativeRegion(this: void, region: NativeAnchorRegion, point: NativeAnchorPoint,
    target?: FrameParent | string, relative?: NativeAnchorPoint, x?: number, y?: number): void;
export function anchorNativeRegion(this: void, region: ExplicitAnchorRegion, point: NativeAnchorPoint,
    target: FrameParent | string, relative: NativeAnchorPoint, x: number, y: number): void;
export function anchorNativeRegion(this: void, region: NativeAnchorRegion | ExplicitAnchorRegion, point: NativeAnchorPoint,
    target?: FrameParent | string | number, relative?: NativeAnchorPoint | number, x?: number, y?: number): void {
    const writer = region as AnchorWriter;
    if (typeof target === "number" && typeof relative === "number") writer.SetPoint(point, target, relative);
    else if (target === undefined && relative === undefined && x === undefined && y === undefined) writer.SetPoint(point);
    else writer.SetPoint(point, target as NativeAnchor["target"], relative as NativeAnchor["relative"], x, y);
}

/** Make a caller-owned native region cover `target`, replacing its anchors. */
export function fillNativeRegion(this: void, region: Pick<Frame, "SetAllPoints">, target: FrameParent | string): void {
    region.SetAllPoints(target);
}

export function readNativeAnchor(this: void, region: ReadableAnchors, index: number): NativeAnchor | undefined {
    const [rawPoint, target, relative, x, y] = region.GetPoint(index);
    const point = reveal(rawPoint);
    if (point === undefined || isSecret(target) || isSecret(relative) || isSecret(x) || isSecret(y)) return;
    return { point, target: target as NativeAnchor["target"], relative: reveal(relative), x: reveal(x), y: reveal(y) };
}

export function captureNativeAnchors(this: void, region: ReadableAnchors): NativeAnchor[] | undefined {
    const count = reveal(region.GetNumPoints());
    if (count === undefined) return;
    const anchors: NativeAnchor[] = [];
    for (let index = 1; index <= count; index++) {
        const anchor = readNativeAnchor(region, index);
        if (anchor === undefined) return;
        anchors.push(anchor);
    }
    return anchors;
}

export function restoreNativeAnchors(this: void, region: NativeAnchorRegion & Pick<Frame, "ClearAllPoints">, anchors: readonly NativeAnchor[]) {
    region.ClearAllPoints();
    for (const anchor of anchors as OwnedReadonlyArray<NativeAnchor>) {
        const { point, target, relative, x, y } = anchor;
        if (target === undefined && relative === undefined) anchorNativeRegion(region, point, x ?? 0, y ?? 0);
        else anchorNativeRegion(region, point, target, relative, x, y);
    }
}

type FrameLookup = (this: void, frame: Frame, name: string) => unknown;
type BaseClear = (this: void, frame: Frame) => void;
type BasePoint = (this: void, frame: Frame, point: NativeAnchorPoint, target: FrameParent, relative: NativeAnchorPoint,
    x: number, y: number) => void;
declare function getmetatable(this: void, value: object): unknown;

/** Place a native frame whose instance layout methods are overridden by the host. The owner checks lockdown. */
export function centerNativeFrameWithBaseMethods(this: void, frame: Frame, parent: FrameParent, x: number, y: number): boolean {
    const result = protect(() => {
        const metadata = reveal(getmetatable(frame));
        const lookup = reveal(rawField<object | FrameLookup>(metadata, "__index"));
        const method = (name: string) => typeof lookup === "function" ? lookup(frame, name) : rawField(lookup, name);
        const clear = reveal(method("ClearAllPoints")) as BaseClear | undefined;
        const set = reveal(method("SetPoint")) as BasePoint | undefined;
        const scale = reveal(frame.GetScale());
        if (typeof clear !== "function" || typeof set !== "function" || typeof scale !== "number" || !Number.isFinite(scale) || scale <= 0) return false;
        clear(frame);
        set(frame, "CENTER", parent, "CENTER", x / scale, y / scale);
        return true;
    });
    return result.ok && result.value;
}

/** Compare a single anchor in place. Opaque native geometry never counts as a match. */
export function matchesNativeAnchor(this: void, region: ReadableAnchors, point: NativeAnchorPoint, target: FrameParent,
    relative = point, x = 0, y = 0, tolerance = 0.02): boolean {
    if (reveal(region.GetNumPoints()) !== 1) return false;
    const [actual, parent, edge, dx, dy] = region.GetPoint(1);
    if (isSecret(actual) || isSecret(parent) || isSecret(edge) || isSecret(dx) || isSecret(dy)) return false;
    return reveal(actual) === point && reveal(parent) === target && (reveal(edge) ?? point) === relative
        && Math.abs((reveal(dx) ?? 0) - x) < tolerance && Math.abs((reveal(dy) ?? 0) - y) < tolerance;
}
