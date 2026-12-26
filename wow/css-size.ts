import { bindingComputed } from "../src/reactivity";
import { isBindingRef } from "../src/bindings";
import type { Binding, NativeStyle } from "../src/elements";
import { relativeLength, resolveLayoutLength, type LayoutLength } from "../src/layout-length";
import type { ImageSizeLimits } from "../src/images";
import { observeCssParent } from "./css-parent";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { FrameParent } from "./frames";
import { insetLayoutSize, readLayoutValue } from "./layout-view";
import { isSecret } from "./native";


type Size = NativeStyle["width"];
type Limit = NativeStyle["minWidth"];
type Style = Pick<NativeStyle, "width" | "height" | "minWidth" | "minHeight" | "maxWidth" | "maxHeight"
    | "top" | "right" | "bottom" | "left" | "autoMargin" | "aspectRatio">;
type Basis = (this: void) => number | undefined;
type Insets = readonly [Binding<LayoutLength>, Binding<LayoutLength>];
const limits = ["minWidth", "maxWidth", "minHeight", "maxHeight"] as const;

export function mayUsePercentage(this: void, value: Size | Limit): boolean {
    return !isSecret(value) && (isBindingRef(value) || relativeLength(value) !== undefined);
}

function bindSize(scope: RuntimeScope, size: Size, minimum: Limit, maximum: Limit,
    basis?: Basis, image = false, insets?: Insets): Size {
    if (size === undefined && insets === undefined || !image && minimum === undefined && maximum === undefined && basis === undefined) return size;
    return bindingComputed(scope, () => {
        const requested = readLayoutValue(size);
        if (!requested.ok) return requested;
        if (image && typeof requested.value === "number" && (!Number.isFinite(requested.value) || requested.value <= 0)) {
            return fail("Image requires positive dimensions");
        }
        const extent = basis?.();
        let resolved = resolveLayoutLength(requested.value, extent);
        if (insets !== undefined && (requested.value === undefined || requested.value === "auto")) {
            const start = readLayoutValue(insets[0]);
            if (!start.ok) return start;
            const end = readLayoutValue(insets[1]);
            if (!end.ok) return end;
            resolved = insetLayoutSize(extent, start.value, end.value);
        }
        if (resolved === undefined) {
            if (relativeLength(requested.value) !== undefined) return ok(image ? 0 : "auto");
            if (image && insets !== undefined) return ok(0);
            return ok(requested.value ?? "auto");
        }
        const min = readLayoutValue(minimum);
        if (!min.ok) return min;
        const max = readLayoutValue(maximum);
        if (!max.ok) return max;
        return ok(Math.max(resolveLayoutLength(min.value, extent) ?? 0, Math.min(resolveLayoutLength(max.value, extent) ?? Infinity, resolved)));
    }, "CSS size");
}

function readImageLimits(style: Style, width?: number, height?: number): Result<ImageSizeLimits> {
    const result: ImageSizeLimits = {};
    for (const key of limits) {
        const value = readLayoutValue(style[key]);
        if (!value.ok) return value;
        result[key] = resolveLayoutLength(value.value, key === "minWidth" || key === "maxWidth" ? width : height);
    }
    return ok(result);
}

function fromRatio(scope: RuntimeScope, source: Size, ratio: NonNullable<Style["aspectRatio"]>, horizontal: boolean): Size {
    if (typeof source === "number" && typeof ratio === "number" && !isSecret(source) && !isSecret(ratio)
        && Number.isFinite(ratio) && ratio > 0) return horizontal ? source * ratio : source / ratio;
    return bindingComputed<number | "auto">(scope, () => {
        const extent = readLayoutValue(source);
        if (!extent.ok) return extent;
        const factor = readLayoutValue(ratio);
        if (!factor.ok) return factor;
        if (typeof extent.value !== "number" || factor.value === undefined) return ok("auto" as const);
        if (!Number.isFinite(factor.value) || factor.value <= 0) return fail("Invalid aspect ratio");
        return ok(horizontal ? extent.value * factor.value : extent.value / factor.value);
    }, "CSS aspect ratio");
}

/** Resolve the CSS lengths of regions sized outside the flow solver. */
export function bindCssSizes(this: void, scope: RuntimeScope, parent: FrameParent, width: Binding<number> | undefined,
    height: Binding<number> | undefined, style?: Style, mode?: "image" | "absolute"): Result<{
        readonly width: Size; readonly height: Size; readonly limits?: (this: void) => Result<ImageSizeLimits>;
    }> | undefined {
    if (style === undefined) return;
    const image = mode === "image";
    const absolute = mode !== undefined && style.autoMargin === undefined;
    const widthInsets = absolute && style.left !== undefined && style.right !== undefined && (style.minWidth !== undefined || style.maxWidth !== undefined)
        ? [style.left, style.right] as const : undefined;
    const heightInsets = absolute && style.top !== undefined && style.bottom !== undefined && (style.minHeight !== undefined || style.maxHeight !== undefined)
        ? [style.top, style.bottom] as const : undefined;
    const relativeWidth = widthInsets !== undefined || width === undefined && mayUsePercentage(style.width)
        || mayUsePercentage(style.minWidth) || mayUsePercentage(style.maxWidth);
    const relativeHeight = heightInsets !== undefined || height === undefined && mayUsePercentage(style.height)
        || mayUsePercentage(style.minHeight) || mayUsePercentage(style.maxHeight);
    const bounded = limits.some(key => style[key] !== undefined);
    const ratio = style.aspectRatio;
    if (!relativeWidth && !relativeHeight && !bounded && ratio === undefined) return;
    let readWidth: Basis | undefined;
    let readHeight: Basis | undefined;
    if (relativeWidth || relativeHeight) {
        const parentSize = observeCssParent(parent, scope);
        if (!parentSize.ok) return parentSize;
        const size = parentSize.value;
        if (relativeWidth) readWidth = () => size?.width.value;
        if (relativeHeight) readHeight = () => size?.height.value;
    }
    let w = bindSize(scope, width ?? style.width, image && ratio === undefined ? undefined : style.minWidth,
        image && ratio === undefined ? undefined : style.maxWidth, readWidth, image, widthInsets);
    let h = bindSize(scope, height ?? style.height, image && ratio === undefined ? undefined : style.minHeight,
        image && ratio === undefined ? undefined : style.maxHeight, readHeight, image, heightInsets);
    if (ratio !== undefined) {
        const autoWidth = width === undefined && (style.width === undefined || style.width === "auto");
        const autoHeight = height === undefined && (style.height === undefined || style.height === "auto");
        if (autoWidth && !autoHeight && !(absolute && style.left !== undefined && style.right !== undefined)) {
            w = bindSize(scope, fromRatio(scope, h, ratio, true), style.minWidth, style.maxWidth, readWidth);
        } else if (autoHeight && !autoWidth && !(absolute && style.top !== undefined && style.bottom !== undefined)) {
            h = bindSize(scope, fromRatio(scope, w, ratio, false), style.minHeight, style.maxHeight, readHeight);
        }
    }
    return ok({
        width: w,
        height: h,
        limits: image && bounded ? () => readImageLimits(style, readWidth?.(), readHeight?.()) : undefined,
    });
}
