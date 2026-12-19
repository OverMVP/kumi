import type { Anchor, Binding, NativeStyle } from "../src/elements";
import type { ReadonlyRef } from "../src/reactivity";
import { resolveLayoutLength, type LayoutLength } from "../src/layout-length";
import { observeCssParent, type CssParentSize } from "./css-parent";
import { fail, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { canAccessRegion } from "./frame-access";
import type { FontString, Frame, FrameParent } from "./frames";
import { readLayoutValue, validateLayoutParent } from "./layout-view";
import { isSecret, reveal, type LuaMultiReturn } from "./native";

type Position = Pick<NativeStyle, "left" | "right" | "top" | "bottom" | "autoMargin">;
type Size = NativeStyle["width"];
type Region = Parameters<typeof validateLayoutParent>[0];

export interface NativeStartTarget {
    kind: "text" | "button";
    target: ReadonlyRef<Frame | undefined>;
}

export type NativeTextEndTarget = ReadonlyRef<FontString | undefined>;

export interface NativeEndTarget {
    kind: "text" | "frame";
    target: NativeTextEndTarget;
}

function finiteInset(value: number | undefined): boolean {
    return value === undefined || Number.isFinite(value);
}

function invalidInset(input: unknown, length: number | undefined, basis: number | undefined): boolean {
    return input !== undefined && length === undefined && (basis !== undefined || resolveLayoutLength(input, 0, true) === undefined);
}

type Points = LuaMultiReturn<[Anchor["point"], Anchor["point"] | undefined, number, number, number, number]>;

function absolutePoints(left: number | undefined, right: number | undefined, top: number | undefined, bottom: number | undefined,
    width: LayoutLength | string | undefined, height: LayoutLength | string | undefined, fullWidth: boolean | undefined, shift: number,
    auto?: readonly [boolean, boolean, boolean, boolean]): Points {
    const centerX = fullWidth !== true && auto?.[1] === true && auto[3] === true && left !== undefined && right !== undefined;
    const centerY = auto?.[0] === true && auto[2] === true && top !== undefined && bottom !== undefined;
    const fillX = !centerX && (fullWidth === true || (width === undefined || width === "auto") && left !== undefined && right !== undefined);
    const fillY = !centerY && (height === undefined || height === "auto") && top !== undefined && bottom !== undefined;
    const side = centerX ? "" : fillX || left !== undefined || right === undefined ? "LEFT" : "RIGHT";
    const edge = centerY ? "" : top !== undefined || bottom === undefined ? "TOP" : "BOTTOM";
    const joined = `${edge}${side}`;
    const point = (joined === "" ? "CENTER" : joined) as Anchor["point"];
    const second = fillX || fillY ? `${fillY ? "BOTTOM" : edge}${fillX ? "RIGHT" : side}` as Anchor["point"] : undefined;
    const x = centerX ? ((left ?? 0) - (right ?? 0)) / 2 : side === "LEFT" ? left ?? 0 : -(right ?? 0);
    const y = (centerY ? ((bottom ?? 0) - (top ?? 0)) / 2 : edge === "TOP" ? -(top ?? 0) : bottom ?? 0) + shift;
    return $multi(point, second, x, y, fillX ? -(right ?? 0) : x, fillY ? (bottom ?? 0) + shift : y);
}

function staticInset(value: unknown): value is number | undefined {
    return !isSecret(value) && (value === undefined || typeof value === "number" && Number.isFinite(value));
}

function staticSize(value: unknown): value is number | "auto" | undefined {
    return typeof value === "string" ? !isSecret(value) && value === "auto" : staticInset(value);
}

/** Write literal artwork anchors once. A binding or special layout feature uses the regular placement path. */
export function placeAbsoluteArtwork(this: void, region: Region, parent: FrameParent, style: Position,
    width: Size, height: Size, fullWidth?: boolean): false | Failure | undefined {
    const { left, right, top, bottom, autoMargin } = style;
    if (autoMargin !== undefined || !staticInset(left) || !staticInset(right) || !staticInset(top) || !staticInset(bottom)
        || !staticSize(width) || !staticSize(height) || isSecret(fullWidth)) return false;
    const safe = validateLayoutParent(region, parent, "absolute");
    if (!safe.ok) return safe;
    const [point, second, x, y, secondX, secondY] = absolutePoints(left, right, top, bottom, width, height, fullWidth, 0);
    region.SetPoint(point, safe.value, point, x, y);
    if (second !== undefined) region.SetPoint(second, safe.value, second, secondX, secondY);
}

export function bindAbsolutePosition(this: void, region: Region, parent: FrameParent, scope: RuntimeScope, style: Position,
    width: Size, height: Size, fullWidth?: boolean, offset?: Binding<number>, startAfter?: NativeStartTarget,
    endBefore?: NativeEndTarget): Failure | undefined {
    if (startAfter !== undefined && endBefore !== undefined) return fail("Absolute text supports one external anchor target");
    let point: Anchor["point"] | undefined, opposite: Anchor["point"] | undefined;
    let previousStart: Frame | undefined;
    let previousEnd: FontString | undefined;
    let needsRepair = false;
    let size: CssParentSize | undefined;
    let x = 0, y = 0, oppositeX = 0, oppositeY = 0;
    const observe = scope.watchEffect(() => {
        const left = readLayoutValue(style.left);
        const right = readLayoutValue(style.right);
        const top = readLayoutValue(style.top);
        const bottom = readLayoutValue(style.bottom);
        const w = readLayoutValue(width);
        const h = readLayoutValue(height);
        const shift = readLayoutValue(offset);
        const margins = readLayoutValue(style.autoMargin);
        if (!margins.ok) return margins;
        if (!left.ok) return left;
        if (!right.ok) return right;
        if (!top.ok) return top;
        if (!bottom.ok) return bottom;
        if (!w.ok) return w;
        if (!h.ok) return h;
        if (!shift.ok) return shift;
        const relative = typeof left.value === "string" || typeof left.value === "object"
            || typeof right.value === "string" || typeof right.value === "object"
            || typeof top.value === "string" || typeof top.value === "object"
            || typeof bottom.value === "string" || typeof bottom.value === "object";
        if (relative && size === undefined) {
            const observed = observeCssParent(parent, scope);
            if (!observed.ok) return observed;
            if (observed.value === undefined) return fail("Percentage insets require readable parent geometry");
            size = observed.value;
        }
        const parentWidth = relative ? size?.width.value : undefined;
        const parentHeight = relative ? size?.height.value : undefined;
        const l = relative ? resolveLayoutLength(left.value, parentWidth, true) : left.value as number | undefined;
        const r = relative ? resolveLayoutLength(right.value, parentWidth, true) : right.value as number | undefined;
        const t = relative ? resolveLayoutLength(top.value, parentHeight, true) : top.value as number | undefined;
        const b = relative ? resolveLayoutLength(bottom.value, parentHeight, true) : bottom.value as number | undefined;
        if (!finiteInset(l) || !finiteInset(r) || !finiteInset(t) || !finiteInset(b)) return fail("Invalid CSS absolute inset");
        if (left.value !== undefined && l === undefined || right.value !== undefined && r === undefined
            || top.value !== undefined && t === undefined || bottom.value !== undefined && b === undefined) {
            // Validate even while the parent is unmeasured. Keep existing points until its show/resize hook retries.
            if (invalidInset(left.value, l, parentWidth) || invalidInset(right.value, r, parentWidth)
                || invalidInset(top.value, t, parentHeight) || invalidInset(bottom.value, b, parentHeight)) {
                return fail("Invalid CSS absolute inset");
            }
            return;
        }
        const [next, second, nextX, nextY, anotherX, anotherY] = absolutePoints(l, r, t, b,
            w.value, h.value, fullWidth, shift.value ?? 0, margins.value);
        if (startAfter?.kind === "text" && (next !== "LEFT" || second !== "RIGHT")) {
            return fail("A native text start target requires centered CSS text stretched between left and right insets");
        }
        if (startAfter?.kind === "button" && (second !== undefined || (next !== "LEFT" && next !== "TOPLEFT"))) {
            return fail("A native button start target requires a single left or top-left CSS anchor");
        }
        const after = startAfter === undefined ? undefined : startAfter.target.value;
        if (startAfter !== undefined && isSecret(after)) return fail("The native start target is unreadable");
        const before = endBefore === undefined ? undefined : endBefore.target.value;
        const frameEnd = endBefore?.kind === "frame";
        if (endBefore?.kind === "text" && (next !== "LEFT" || second !== "RIGHT")) {
            return fail("A native text end target requires centered CSS text with left and right insets");
        }
        if (frameEnd && (next !== "RIGHT" || second !== undefined)) {
            return fail("A native frame end target requires a single centered CSS right anchor");
        }
        if (endBefore !== undefined && isSecret(before)) return fail("The native end target is unreadable");
        const another = endBefore !== undefined && before === undefined ? undefined : second;
        if (!needsRepair && point === next && opposite === another && x === nextX && y === nextY && oppositeX === anotherX && oppositeY === anotherY
            && previousStart === after && previousEnd === before) return;
        const permitted = validateLayoutParent(region, parent, "absolute");
        if (!permitted.ok) return permitted;
        const start = after === undefined ? permitted : validateLayoutParent(region, after);
        if (!start.ok) return start;
        if (before !== undefined) {
            if (before === region || !canAccessRegion(before) || reveal(before.GetObjectType()) !== "FontString") {
                return fail("Invalid native end target");
            }
            const targetParent = reveal(before.GetParent()) as FrameParent | undefined;
            if (targetParent === undefined) return fail("The native end target has no readable parent");
            const end = validateLayoutParent(before, targetParent);
            if (!end.ok) return end;
        }
        if (endBefore === undefined) {
            if (point !== undefined) region.ClearAllPoints();
            const relative = after === undefined ? next : next === "TOPLEFT" ? "TOPRIGHT" : "RIGHT";
            region.SetPoint(next, start.value, relative, nextX, nextY);
            if (another !== undefined) region.SetPoint(another, permitted.value, another, anotherX, anotherY);
        } else {
            const firstTarget = frameEnd ? before : undefined;
            const applied = scope.protect(() => {
                if (point !== undefined || needsRepair) region.ClearAllPoints();
                region.SetPoint(next, firstTarget ?? permitted.value, firstTarget === undefined ? next : "LEFT", nextX, nextY);
                if (before !== undefined && another !== undefined) region.SetPoint(another, before, "LEFT", anotherX, anotherY);
            });
            if (!applied.ok) {
                const restored = scope.protect(() => {
                    region.ClearAllPoints();
                    const previousFirst = frameEnd ? previousEnd : undefined;
                    if (point !== undefined) {
                        region.SetPoint(point, previousFirst ?? permitted.value, previousFirst === undefined ? point : "LEFT", x, y);
                    }
                    if (opposite !== undefined && previousEnd !== undefined) region.SetPoint(opposite, previousEnd, "LEFT", oppositeX, oppositeY);
                });
                needsRepair = !restored.ok;
                const kind = frameEnd ? "frame" : "text";
                return restored.ok ? applied : fail(applied.reason + ". Could not restore native " + kind + " anchors: " + restored.reason);
            }
            needsRepair = false;
        }
        point = next; opposite = another;
        x = nextX; y = nextY; oppositeX = anotherX; oppositeY = anotherY;
        previousStart = after;
        previousEnd = before;
    });
    return observe.ok ? undefined : observe;
}
