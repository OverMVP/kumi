import type { Binding } from "./elements";
import { fail, ok, type Result } from "./result";
import type { RuntimeScope } from "./runtime";

/** A statically imported image, resolved for the target at build time. */
export interface ImageAsset {
    readonly path: string;
    readonly width?: number;
    readonly height?: number;
    readonly uMax?: number;
    readonly vMax?: number;
}

export function imageSize(source: ImageAsset, width?: number, height?: number) {
    const ratio = source.width !== undefined && source.height !== undefined && source.height > 0
        ? source.width / source.height : undefined;
    if (width === undefined && height === undefined) return { width: source.width, height: source.height };
    if (width === undefined && height !== undefined && ratio !== undefined) return { width: height * ratio, height };
    if (height === undefined && width !== undefined && ratio !== undefined) return { width, height: width / ratio };
    return { width, height };
}
function scaleDimension(scope: RuntimeScope, dimension: Binding<number>, scale: number) {
    if (typeof dimension === "number") return dimension * scale;
    return scope.computedResult(() => {
        const current = dimension.value;
        if (typeof current === "number") return ok(current * scale);
        return current.ok ? ok(current.value * scale) : current;
    });
}

export function bindImageSize(scope: RuntimeScope, source: ImageAsset, width?: Binding<number>, height?: Binding<number>) {
    if (typeof width !== "object" && typeof height !== "object") return imageSize(source, width, height);
    const { width: originalWidth, height: originalHeight } = source;
    if (originalWidth && originalHeight) {
        if (width === undefined && height !== undefined) width = scaleDimension(scope, height, originalWidth / originalHeight);
        if (height === undefined && width !== undefined) height = scaleDimension(scope, width, originalHeight / originalWidth);
    }
    return { width, height };
}

export function positiveImageDimension(scope: RuntimeScope, dimension: Binding<number> | undefined): Result<Binding<number>> {
    function validate(value: number) {
        return Number.isFinite(value) && value > 0 ? ok(value) : fail("Image requires positive dimensions");
    }
    if (dimension === undefined) return fail("Image requires positive dimensions");
    if (typeof dimension === "number") return validate(dimension);
    return ok(scope.computedResult(() => {
        const current = dimension.value;
        if (typeof current === "number") return validate(current);
        return current.ok ? validate(current.value) : current;
    }));
}
