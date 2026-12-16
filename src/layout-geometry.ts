import { type Axis, type Item, type Dimension, type Distribution } from "./flex-layout";

export function clamp(size: number, axis: Axis, minimum = axis.minimum) {
    return Math.max(minimum, Math.min(axis.maximum, size));
}

export function innerSize(size: number, axis: Axis) {
    return Math.max(0, size - axis.paddingStart - axis.paddingEnd);
}

export function margins(axis: Axis) {
    return axis.marginStart + axis.marginEnd;
}

export function axisGap(item: Item, dimension: Dimension) {
    const style = item.source.style;
    return (dimension === "width" ? style.columnGap : style.rowGap) ?? style.gap ?? 0;
}

export function lineGap(item: Item) {
    return item.source.style.rowGap ?? item.source.style.gap ?? 0;
}

export function alignedOffset(alignment: Distribution | undefined, space: number, count = 1) {
    if (alignment === "center") return space / 2;
    if (alignment === "flex-end" || alignment === "end") return space;
    if (alignment === "space-around" && count > 0) return Math.max(0, space) / (2 * count);
    if (alignment === "space-evenly") return Math.max(0, space) / (count + 1);
    return 0;
}

export function distributedGap(alignment: Distribution | undefined, space: number, count: number) {
    if (space <= 0 || count < 2) return 0;
    if (alignment === "space-between") return space / (count - 1);
    if (alignment === "space-around") return space / count;
    if (alignment === "space-evenly") return space / (count + 1);
    return 0;
}
