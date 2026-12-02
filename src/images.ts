import type { Binding } from "./elements";
import { derived } from "./reactivity";
import { fail, ok, type Result } from "./result";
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

function readSize(binding: SizeBinding | undefined): Result<number | undefined> {
    if (typeof binding !== "object") return ok(binding === "auto" ? undefined : binding);
    const value = binding.value;
    if (typeof value !== "object") return ok(value === "auto" ? undefined : value);
    return value.ok ? ok(value.value === "auto" ? undefined : value.value) : value;
}

export function bindImageSize(scope: RuntimeScope, source: ImageAsset, width?: SizeBinding, height?: SizeBinding) {
    if (typeof width !== "object" && typeof height !== "object") {
        return imageSize(source, width === "auto" ? undefined : width, height === "auto" ? undefined : height);
    }
    const measured = scope.computedResult(() => {
        const w = readSize(width);
        if (!w.ok) return w;
        const h = readSize(height);
        if (!h.ok) return h;
        return ok(imageSize(source, w.value, h.value));
    });
    const dimension = (key: "width" | "height") => scope.computedResult(() => {
        const current = measured.value;
        if (!current.ok) return current;
        const value = current.value[key];
        return value === undefined ? fail("Image requires positive dimensions") : ok(value);
    });
    return { width: dimension("width"), height: dimension("height") };
}

export function positiveImageDimension(scope: RuntimeScope | undefined, dimension: SizeBinding | undefined): Result<Binding<number>> {
    function validate(value: number | "auto" | undefined) {
        return typeof value === "number" && Number.isFinite(value) && value > 0 ? ok(value) : fail("Image requires positive dimensions");
    }
    if (typeof dimension !== "object") return validate(dimension);
    const read = () => {
        const current = dimension.value;
        if (typeof current !== "object") return validate(current);
        return current.ok ? validate(current.value) : current;
    };
    return ok(scope === undefined ? derived(read) : scope.computedResult(read));
}
