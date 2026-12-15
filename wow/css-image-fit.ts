import type { NativeStyle } from "../src/elements";
import type { LayoutRect } from "../src/flex-layout";
import type { ImageAsset } from "../src/images";
import { fail, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { observeCssParent } from "./css-parent";
import type { Frame, Texture } from "./frames";
import { reveal } from "./native";
import { resolveLayoutLength } from "../src/layout-length";
import { readLayoutValue } from "./layout-view";

type Fit = NonNullable<NativeStyle["objectFit"]>;
type Position = NativeStyle["objectPosition"];
export type FitRect = (this: void, rect: LayoutRect) => LayoutRect;

export function coordinates(texture: Texture, mirror: NativeStyle["mirror"], l: number, r: number, t: number, b: number) {
    const x = mirror === "x" || mirror === "both";
    const y = mirror === "y" || mirror === "both";
    texture.SetTexCoord(x ? r : l, x ? l : r, y ? b : t, y ? t : b);
}

/** Apply UV cropping to the visible asset, excluding padding to power-of-two dimensions. */
export function imageFit(texture: Texture, source: ImageAsset, fit: Fit, point?: Position, mirror?: NativeStyle["mirror"]): FitRect {
    const ratio = source.width! / source.height!;
    const u = source.uMax ?? 1, v = source.vMax ?? 1;
    const px = point?.[0] ?? 0.5, py = point?.[1] ?? 0.5;
    let previous = 0;
    return rect => {
        if (rect.width <= 0 || rect.height <= 0) return rect;
        const proportion = rect.width / rect.height / ratio;
        if (fit === "cover") {
            if (previous !== proportion) {
                const w = Math.min(1, proportion), h = Math.min(1, 1 / proportion);
                const x = (1 - w) * px, y = (1 - h) * py;
                coordinates(texture, mirror, x * u, (x + w) * u, y * v, (y + h) * v);
                previous = proportion;
            }
            return rect;
        }
        const width = Math.min(rect.width, rect.height * ratio);
        const height = Math.min(rect.height, rect.width / ratio);
        return { width, height, x: rect.x + (rect.width - width) * px, y: rect.y + (rect.height - height) * py };
    };
}

export function fitStandalone(scope: RuntimeScope, texture: Texture, parent: Frame, fit: FitRect, contain: boolean,
    fill: boolean, width?: number, height?: number, style?: NativeStyle): Failure | undefined {
    function apply(w: number, h: number, x = 0, y = 0) {
        if (w <= 0 || h <= 0) return;
        const rect = fit({ x, y, width: w, height: h });
        if (!contain) return;
        texture.ClearAllPoints();
        if (fill) texture.SetPoint("TOPLEFT", parent, "TOPLEFT", rect.x, -rect.y);
        else texture.SetPoint("CENTER", parent, "CENTER", rect.x + (rect.width - w) / 2, (h - rect.height) / 2 - rect.y);
        texture.SetSize(rect.width, rect.height);
    }
    if (!fill && width !== undefined && height !== undefined) {
        apply(width, height);
        return;
    }
    const observed = observeCssParent(parent, scope);
    if (!observed.ok) return observed;
    const size = observed.value;
    if (size === undefined) return fail("Fitted image needs a sized parent");
    const watched = scope.watchEffect(() => {
        const w = size.width.value, h = size.height.value;
        if (w === undefined || h === undefined) return;
        if (fill && style !== undefined) {
            const left = readLayoutValue(style.left), right = readLayoutValue(style.right);
            const top = readLayoutValue(style.top), bottom = readLayoutValue(style.bottom);
            if (!left.ok) return left;
            if (!right.ok) return right;
            if (!top.ok) return top;
            if (!bottom.ok) return bottom;
            const x = resolveLayoutLength(left.value, w, true) ?? 0;
            const y = resolveLayoutLength(top.value, h, true) ?? 0;
            apply(w - x - (resolveLayoutLength(right.value, w, true) ?? 0),
                h - y - (resolveLayoutLength(bottom.value, h, true) ?? 0), x, y);
        } else if (fill) apply(w, h);
        else {
            const [measuredWidth, measuredHeight] = texture.GetSize();
            apply(reveal(measuredWidth) ?? 0, reveal(measuredHeight) ?? 0);
        }
    });
    if (!watched.ok) return watched;
}
