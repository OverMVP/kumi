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
