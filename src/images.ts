import { bindingComputed } from "./reactivity";
import type { Binding } from "./elements";
import { derived } from "./reactivity";
import { clamp } from "../utils/number";
import { fail, ok, type Failure, type Result } from "./result";
import type { RuntimeScope } from "./runtime";
import type { RGBA } from "../utils/colors";

/** A WoW image can paint a vertical fill in place of its source texture. */
export interface ImageVerticalGradient {
    readonly bottom: Readonly<RGBA>;
    readonly top: Readonly<RGBA>;
    readonly fallback: Readonly<RGBA>;
}

/** A statically imported image, resolved for the target at build time. */
export interface ImageAsset {
    readonly path: string;
    readonly width?: number;
    readonly height?: number;
    readonly uMax?: number;
    readonly vMax?: number;
}

/** A decorative WoW texture in logical units relative to its frame's top-left corner. */
export interface NativeImageLayer {
    readonly source: string | number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export function imageSize(source: ImageAsset, width?: number, height?: number) {
    const ratio = source.width !== undefined && source.height !== undefined && source.height > 0
        ? source.width / source.height : undefined;
    if (width === undefined && height === undefined) return { width: source.width, height: source.height };
    if (width === undefined && height !== undefined && ratio !== undefined) return { width: height * ratio, height };
    if (height === undefined && width !== undefined && ratio !== undefined) return { width, height: width / ratio };
    return { width, height };
}
type SizeBinding = Binding<number | "auto">;

export interface ImageSizeLimits {
    minWidth?: number;
    maxWidth?: number;
    minHeight?: number;
    maxHeight?: number;
}

function limitedImageSize(source: ImageAsset, width: number | undefined, height: number | undefined, limits: ImageSizeLimits) {
    const minWidth = limits.minWidth ?? 0;
    const maxWidth = Math.max(minWidth, limits.maxWidth ?? Infinity);
    const minHeight = limits.minHeight ?? 0;
    const maxHeight = Math.max(minHeight, limits.maxHeight ?? Infinity);
    const naturalWidth = source.width;
    const naturalHeight = source.height;
    if (width === undefined && height === undefined && naturalWidth !== undefined && naturalWidth > 0
        && naturalHeight !== undefined && naturalHeight > 0) {
        const minimum = Math.max(minWidth / naturalWidth, minHeight / naturalHeight);
        const maximum = Math.min(maxWidth / naturalWidth, maxHeight / naturalHeight);
        const scale = Math.max(minimum, Math.min(maximum, 1));
        return { width: clamp(naturalWidth * scale, minWidth, maxWidth), height: clamp(naturalHeight * scale, minHeight, maxHeight) };
    }
    const sized = imageSize(source, width === undefined ? undefined : clamp(width, minWidth, maxWidth),
        height === undefined ? undefined : clamp(height, minHeight, maxHeight));
    if (sized.width !== undefined) sized.width = clamp(sized.width, minWidth, maxWidth);
    if (sized.height !== undefined) sized.height = clamp(sized.height, minHeight, maxHeight);
    return sized;
}

// A dimension is scalar, so failures are unambiguous without boxing successful reads.
function readSize(binding: SizeBinding | undefined): number | undefined | Failure {
    const current = typeof binding === "object" ? binding.value : binding;
    if (typeof current === "object" && !current.ok) return current;
    const value = typeof current === "object" ? current.value : current;
    return value === "auto" ? undefined : value;
}

export function bindImageSize(scope: RuntimeScope, source: ImageAsset, width?: SizeBinding, height?: SizeBinding,
    limits?: (this: void) => Result<ImageSizeLimits>) {
    if (limits === undefined && typeof width !== "object" && typeof height !== "object") {
        return imageSize(source, width === "auto" ? undefined : width, height === "auto" ? undefined : height);
    }
    const measured = bindingComputed(scope, () => {
        const w = readSize(width);
        if (typeof w === "object") return w;
        const h = readSize(height);
        if (typeof h === "object") return h;
        if (limits === undefined) return ok(imageSize(source, w, h));
        const bounded = limits();
        return bounded.ok ? ok(limitedImageSize(source, w, h, bounded.value)) : bounded;
    });
    const dimension = (key: "width" | "height") => bindingComputed(scope, () => {
        const current = measured.result;
        if (!current.ok) return current;
        const value = current.value[key];
        return value === undefined ? fail("Image requires positive dimensions") : ok(value);
    });
    return { width: dimension("width"), height: dimension("height") };
}

export function positiveImageDimension(scope: RuntimeScope | undefined, dimension: SizeBinding | undefined, allowZero = false): Result<Binding<number>> {
    function validate(value: number | "auto" | undefined) {
        return typeof value === "number" && Number.isFinite(value) && (value > 0 || allowZero && value === 0)
            ? ok(value) : fail("Image requires positive dimensions");
    }
    if (typeof dimension !== "object") return validate(dimension);
    const read = () => {
        const current = dimension.value;
        if (typeof current !== "object") return validate(current);
        return current.ok ? validate(current.value) : current;
    };
    return ok(scope === undefined ? derived(read) : bindingComputed(scope, read));
}
