import type { Anchor, Binding, NativeStyle } from "../src/elements";
import type { ReadonlyRef } from "../src/reactivity";
import { fail, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { canAccessRegion } from "./frame-access";
import type { FontString, Frame, FrameParent } from "./frames";
import { readLayoutValue, validateLayoutParent } from "./layout-view";
import { isSecret, reveal } from "./native";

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

export function bindAbsolutePosition(this: void, region: Region, parent: FrameParent, scope: RuntimeScope, style: Position,
    width: Size, height: Size, fullWidth?: boolean, offset?: Binding<number>, startAfter?: NativeStartTarget,
    endBefore?: NativeEndTarget): Failure | undefined {
    if (startAfter !== undefined && endBefore !== undefined) return fail("Absolute text supports one external anchor target");
    let point: Anchor["point"] | undefined, opposite: Anchor["point"] | undefined;
    let previousStart: Frame | undefined;
    let previousEnd: FontString | undefined;
    let needsRepair = false;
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
        if (!finiteInset(left.value) || !finiteInset(right.value) || !finiteInset(top.value) || !finiteInset(bottom.value)) {
            return fail("Invalid CSS absolute inset");
        }
        // Auto margins between two insets center the box on that axis (CSS `inset` + `margin: auto`), at its own size.
        const auto = margins.value;
        const centerX = fullWidth !== true && auto?.[1] === true && auto[3] === true && left.value !== undefined && right.value !== undefined;
        const centerY = auto?.[0] === true && auto[2] === true && top.value !== undefined && bottom.value !== undefined;
        const fillX = !centerX && (fullWidth === true || (w.value === undefined || w.value === "auto") && left.value !== undefined && right.value !== undefined);
        const fillY = !centerY && (h.value === undefined || h.value === "auto") && top.value !== undefined && bottom.value !== undefined;
        const side = centerX ? "" : fillX || left.value !== undefined || right.value === undefined ? "LEFT" : "RIGHT";
        const edge = centerY ? "" : top.value !== undefined || bottom.value === undefined ? "TOP" : "BOTTOM";
        // An explicit check: an empty string is truthy in Lua, so `|| "CENTER"` would pass "" to SetPoint.
        const joined = `${edge}${side}`;
        const next = (joined === "" ? "CENTER" : joined) as Anchor["point"];
        const second = fillX || fillY ? `${fillY ? "BOTTOM" : edge}${fillX ? "RIGHT" : side}` as Anchor["point"] : undefined;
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
        const moving = shift.value ?? 0;
        const nextX = centerX ? ((left.value ?? 0) - (right.value ?? 0)) / 2 : side === "LEFT" ? left.value ?? 0 : -(right.value ?? 0);
        const nextY = (centerY ? ((bottom.value ?? 0) - (top.value ?? 0)) / 2 : edge === "TOP" ? -(top.value ?? 0) : bottom.value ?? 0) + moving;
        const anotherX = fillX ? -(right.value ?? 0) : nextX;
        const anotherY = fillY ? (bottom.value ?? 0) + moving : nextY;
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
