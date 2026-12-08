import { isBindingRef } from "../src/bindings";
import type { Binding, NativeStyle } from "../src/elements";
import { layoutPercent, resolveLayoutLength } from "../src/flex-layout";
import type { ImageSizeLimits } from "../src/images";
import { ref } from "../src/reactivity";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { FrameParent } from "./frames";
import { insetLayoutSize, layoutSizeParent, readLayoutParentSize, readLayoutValue } from "./layout-view";
import { isSecret } from "./native";
import { hookScript } from "./native-hooks";

type Size = NativeStyle["width"];
type Limit = NativeStyle["minWidth"];
type Style = Pick<NativeStyle, "width" | "height" | "minWidth" | "minHeight" | "maxWidth" | "maxHeight"
    | "top" | "right" | "bottom" | "left" | "autoMargin">;
type Basis = (this: void) => number | undefined;
type Insets = readonly [Binding<number>, Binding<number>];
const limits = ["minWidth", "maxWidth", "minHeight", "maxHeight"] as const;

export function mayUsePercentage(this: void, value: Size | Limit): boolean {
    return !isSecret(value) && (isBindingRef(value) || layoutPercent(value) !== undefined);
}

function bindSize(scope: RuntimeScope, size: Size, minimum: Limit, maximum: Limit,
    basis?: Basis, image = false, insets?: Insets): Size {
    if (size === undefined && insets === undefined || !image && minimum === undefined && maximum === undefined && basis === undefined) return size;
    return scope.computedResult(() => {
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
            if (layoutPercent(requested.value) !== undefined) return ok(image ? 0 : "auto");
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
    if (!relativeWidth && !relativeHeight && !bounded) return;
    let readWidth: Basis | undefined;
    let readHeight: Basis | undefined;
    if (relativeWidth || relativeHeight) {
        const initial = readLayoutParentSize(parent);
        const parentWidth = ref(initial?.width);
        const parentHeight = ref(initial?.height);
        if (relativeWidth) readWidth = () => parentWidth.value;
        if (relativeHeight) readHeight = () => parentHeight.value;
        const frame = layoutSizeParent(parent);
        if (frame !== undefined) {
            const update = () => {
                const next = readLayoutParentSize(frame);
                parentWidth.value = next?.width;
                parentHeight.value = next?.height;
            };
            const resized = hookScript(frame, "OnSizeChanged", update, scope);
            if (!resized.ok) return resized;
            const shown = hookScript(frame, "OnShow", update, scope);
            if (!shown.ok) { resized.value(); return shown; }
        }
    }
    return ok({
        width: bindSize(scope, width ?? style.width, image ? undefined : style.minWidth, image ? undefined : style.maxWidth, readWidth, image, widthInsets),
        height: bindSize(scope, height ?? style.height, image ? undefined : style.minHeight, image ? undefined : style.maxHeight, readHeight, image, heightInsets),
        limits: image && bounded ? () => readImageLimits(style, readWidth?.(), readHeight?.()) : undefined,
    });
}
