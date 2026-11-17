import type { Anchor, Binding, NativeStyle } from "../src/elements";
import { fail, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { FrameParent } from "./frames";
import { readLayoutValue, validateLayoutParent } from "./layout-view";

type Position = Pick<NativeStyle, "left" | "right" | "top" | "bottom">;
type Size = NativeStyle["width"];
type Region = Parameters<typeof validateLayoutParent>[0];

export function bindAbsolutePosition(this: void, region: Region, parent: FrameParent, scope: RuntimeScope, style: Position,
    width: Size, height: Size, fullWidth?: boolean, offset?: Binding<number>): Failure | undefined {
    let point: Anchor["point"] | undefined, opposite: Anchor["point"] | undefined;
    let x = 0, y = 0, oppositeX = 0, oppositeY = 0;
    const observe = scope.watchEffect(() => {
        const left = readLayoutValue(style.left);
        const right = readLayoutValue(style.right);
        const top = readLayoutValue(style.top);
        const bottom = readLayoutValue(style.bottom);
        const w = readLayoutValue(width);
        const h = readLayoutValue(height);
        const shift = readLayoutValue(offset);
        if (!left.ok) return left;
        if (!right.ok) return right;
        if (!top.ok) return top;
        if (!bottom.ok) return bottom;
        if (!w.ok) return w;
        if (!h.ok) return h;
        if (!shift.ok) return shift;
        const sides = [left.value, right.value, top.value, bottom.value];
        if (sides.some(value => value !== undefined && !Number.isFinite(value))) return fail("Invalid CSS absolute inset");
        const fillX = fullWidth === true || (w.value === undefined || w.value === "auto") && left.value !== undefined && right.value !== undefined;
        const fillY = (h.value === undefined || h.value === "auto") && top.value !== undefined && bottom.value !== undefined;
        const side = fillX || left.value !== undefined || right.value === undefined ? "LEFT" : "RIGHT";
        const edge = top.value !== undefined || bottom.value === undefined ? "TOP" : "BOTTOM";
        const next = `${edge}${side}` as Anchor["point"];
        const another = fillX || fillY ? `${fillY ? "BOTTOM" : edge}${fillX ? "RIGHT" : side}` as Anchor["point"] : undefined;
        const moving = shift.value ?? 0;
        const nextX = side === "LEFT" ? left.value ?? 0 : -(right.value ?? 0);
        const nextY = (edge === "TOP" ? -(top.value ?? 0) : bottom.value ?? 0) + moving;
        const anotherX = fillX ? -(right.value ?? 0) : nextX;
        const anotherY = fillY ? (bottom.value ?? 0) + moving : nextY;
        if (point === next && opposite === another && x === nextX && y === nextY && oppositeX === anotherX && oppositeY === anotherY) return;
        const permitted = validateLayoutParent(region, parent);
        if (!permitted.ok) return permitted;
        if (point !== undefined) region.ClearAllPoints();
        region.SetPoint(next, permitted.value, next, nextX, nextY);
        if (another !== undefined) region.SetPoint(another, permitted.value, another, anotherX, anotherY);
        point = next; opposite = another;
        x = nextX; y = nextY; oppositeX = anotherX; oppositeY = anotherY;
    });
    return observe.ok ? undefined : observe;
}
