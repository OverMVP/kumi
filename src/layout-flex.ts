import { resolveLayoutLength, resolveRelative } from "./layout-length";
import { ownedArray, type OwnedReadonlyArray, type OwnedRecord } from "./owned-collections";
import { clamp, innerSize, margins } from "./layout-geometry";
import { minContentBox } from "./layout-grid";
import { type Axis, type Item, type Dimension } from "./flex-layout";

export function axisWithBasis(box: Axis, basis: number | undefined): Axis {
    if (basis === undefined || box.minimumPercent === undefined && box.maximumPercent === undefined) return box;
    const minimum = box.minimumPercent === undefined ? box.minimum : Math.max(box.minimum, resolveRelative(box.minimumPercent, basis));
    const maximum = box.maximumPercent === undefined ? box.maximum : resolveRelative(box.maximumPercent, basis);
    return { ...box as OwnedRecord<Axis>, minimum, maximum: Math.max(minimum, maximum) };
}

export function flexBasis(item: Item, preferred: number, available?: number) {
    return resolveLayoutLength(item.source.style.flexBasis, available) ?? preferred;
}

export function preferredSize(item: Item, dimension: Dimension, available: number) {
    const box = item[dimension];
    if (dimension === "width" && item.source.fullWidth === true) return Math.max(0, available - margins(box));
    if (box.percent !== undefined) return resolveRelative(box.percent, available);
    if (box.intrinsic === "fit-content") return Math.min(box.preferred, Math.max(minContentBox(item), available - margins(box)));
    return box.preferred;
}

export interface FlexibleItem {
    box: Axis;
    minimum: number;
    base: number;
    hypothetical: number;
    grow: number;
    shrink: number;
    target: number;
    violation: number;
    frozen: boolean;
}

interface FlexSpace {
    available: number;
    grow: boolean;
    initial: number;
}

function remainingSpace(items: OwnedReadonlyArray<FlexibleItem>, available: number) {
    let remaining = available;
    for (const item of items) remaining -= item.frozen ? item.target : item.base;
    return remaining;
}

function resolveWeights(items: OwnedReadonlyArray<FlexibleItem>, grow: boolean) {
    let factors = 0, weights = 0;
    for (const item of items) {
        if (item.frozen) continue;
        factors += grow ? item.grow : item.shrink;
        weights += grow ? item.grow : item.shrink * innerSize(item.base, item.box);
    }
    return { factors, weights };
}

/** Return true when all remaining targets fit their bounds or settle in one clamp. */
function distribute(items: OwnedReadonlyArray<FlexibleItem>, space: FlexSpace) {
    const { grow } = space;
    const { factors, weights } = resolveWeights(items, grow);
    if (factors === 0) return true;

    let remaining = remainingSpace(items, space.available);
    if (factors < 1) {
        const partial = space.initial * factors;
        if (Math.abs(partial) < Math.abs(remaining)) remaining = partial;
    }

    const delta = grow ? remaining : -Math.abs(remaining);
    let totalViolation = 0;
    for (const item of items) {
        if (item.frozen) continue;
        const weight = grow ? item.grow : item.shrink * innerSize(item.base, item.box);
        const share = weights === 0 ? 0 : delta * (weight / weights);
        const proposed = item.base + share;
        item.target = clamp(proposed, item.box, item.minimum);
        item.violation = item.target - proposed;
        totalViolation += item.violation;
    }
    if (!Number.isFinite(totalViolation) || totalViolation === 0) return true;
    for (const item of items) {
        if (!item.frozen && (totalViolation > 0 ? item.violation > 0 : item.violation < 0)) item.frozen = true;
    }
    return false;
}

/**
 * CSS `min-height: auto` of a flex item in a column: it does not shrink below its specified height, or below its
 * content when it is a container (2026-11-22: a `flex: 1` field with height 48 straight in a column resolved to 0 and the
 * next field overlapped it). Text and other leaves without a height keep no minimum here, nor does a row's width yet.
 */
export function automaticMinimum(child: Item, dimension: Dimension, box: Axis): number {
    if (dimension !== "height" || child.source.style.minHeight !== undefined) return box.minimum;
    if (box.specified === undefined && child.children === undefined) return box.minimum;
    return clamp(box.preferred, box);
}

export function resolveMainAxis(children: OwnedReadonlyArray<Item>, dimension: Dimension, inner: number, gap: number, block = false,
    basis?: number) {
    let available = inner - gap * Math.max(0, children.length - 1);
    let hypotheticalTotal = 0;
    const items = ownedArray<FlexibleItem>();
    for (const child of children) {
        const box = axisWithBasis(child[dimension], inner);
        const minimum = block ? box.minimum : automaticMinimum(child, dimension, box);
        const base = flexBasis(child, preferredSize(child, dimension, inner), basis);
        const hypothetical = clamp(base, box, minimum);
        hypotheticalTotal += hypothetical;
        available -= margins(box);
        const item = child.flexible ??= {} as FlexibleItem;
        item.box = box;
        item.minimum = minimum;
        item.base = base;
        item.hypothetical = hypothetical;
        // A block's children keep their size, overflowing instead of shrinking.
        item.grow = block ? 0 : child.source.style.flexGrow ?? 0;
        item.shrink = block ? 0 : child.source.style.flexShrink ?? 1;
        item.target = hypothetical;
        item.violation = 0;
        items.push(item);
    }

    const grow = hypotheticalTotal < available;
    for (const item of items) {
        item.frozen = grow ? item.grow === 0 || item.base > item.hypothetical
            : item.shrink === 0 || item.base < item.hypothetical;
    }
    const space = { available, grow, initial: remainingSpace(items, available) };
    while (!distribute(items, space)) {
        // Freezing at least one bound violation makes progress on every round.
    }
    return items;
}
