type FlexAlignment = "flex-start" | "center" | "flex-end" | "stretch";
type Insets = number | readonly [number, number] | readonly [number, number, number]
    | readonly [number, number, number, number];
type Size = number | "auto";

export interface FlexStyle {
    width?: Size;
    height?: Size;
    minWidth?: number;
    minHeight?: number;
    maxWidth?: number;
    maxHeight?: number;
    padding?: Insets;
    margin?: Insets;
    gap?: number;
    flexDirection?: "row" | "column";
    justifyContent?: "flex-start" | "center" | "flex-end" | "space-between";
    alignItems?: FlexAlignment;
    alignSelf?: FlexAlignment | "auto";
    flexBasis?: Size;
    flexGrow?: number;
    flexShrink?: number;
}

export interface LayoutSize {
    width: number;
    height: number;
}

export interface LayoutRect extends LayoutSize {
    x: number;
    y: number;
}

export interface FlexNode {
    style: FlexStyle;
    children?: readonly FlexNode[];
    /** Content size at natural width, or at the given inner width for height measurement. */
    measure?(this: void, width?: number): LayoutSize;
    fullWidth?: boolean;
}

export interface FlexLayout {
    rect: LayoutRect;
    children: readonly FlexLayout[];
}

type Dimension = keyof LayoutSize;

interface Axis {
    paddingStart: number;
    paddingEnd: number;
    marginStart: number;
    marginEnd: number;
    minimum: number;
    maximum: number;
    specified?: number;
    preferred: number;
}

interface Item {
    source: FlexNode;
    main: Dimension;
    width: Axis;
    height: Axis;
    children?: Item[];
    result: FlexLayout;
}

function edges(insets: Insets = 0): readonly [number, number, number, number] {
    if (typeof insets === "number") return [insets, insets, insets, insets];
    const [top, right, bottom = top, left = right] = insets;
    return [top, right, bottom, left];
}

function axis(size: Size | undefined, minimum: number | undefined, maximum: number | undefined,
    paddingStart: number, paddingEnd: number, marginStart: number, marginEnd: number): Axis {
    const floor = Math.max(paddingStart + paddingEnd, minimum ?? 0);
    return {
        paddingStart, paddingEnd, marginStart, marginEnd,
        minimum: floor,
        maximum: Math.max(floor, maximum ?? Infinity),
        specified: typeof size === "number" ? size : undefined,
        preferred: 0,
    };
}

function clamp(size: number, axis: Axis) {
    return Math.max(axis.minimum, Math.min(axis.maximum, size));
}

function innerSize(size: number, axis: Axis) {
    return Math.max(0, size - axis.paddingStart - axis.paddingEnd);
}

function margins(axis: Axis) {
    return axis.marginStart + axis.marginEnd;
}

function prepare(source: FlexNode): Item {
    const { style } = source;
    const [top, right, bottom, left] = edges(style.padding);
    const [marginTop, marginRight, marginBottom, marginLeft] = edges(style.margin);
    const children = source.children?.map(child => prepare(child));
    return {
        source,
        main: style.flexDirection === "column" ? "height" : "width",
        width: axis(style.width, style.minWidth, style.maxWidth, left, right, marginLeft, marginRight),
        height: axis(style.height, style.minHeight, style.maxHeight, top, bottom, marginTop, marginBottom),
        children,
        result: { rect: { x: 0, y: 0, width: 0, height: 0 }, children: children?.map(child => child.result) ?? [] },
    };
}

function flexBasis(item: Item, preferred: number) {
    const basis = item.source.style.flexBasis;
    return typeof basis === "number" ? basis : preferred;
}

function measureLeaf(item: Item, dimension: Dimension) {
    const target = item[dimension];
    const width = dimension === "height" ? innerSize(item.result.rect.width, item.width) : undefined;
    const measured = item.source.measure?.(width)[dimension] ?? 0;
    return measured + target.paddingStart + target.paddingEnd;
}

function measureAxis(item: Item, dimension: Dimension) {
    const { children } = item;
    const target = item[dimension];
    if (children === undefined) {
        target.preferred = target.specified ?? measureLeaf(item, dimension);
        return;
    }

    const onMainAxis = item.main === dimension;
    let content = 0;
    for (const child of children) {
        measureAxis(child, dimension);
        const box = child[dimension];
        const base = onMainAxis ? flexBasis(child, box.preferred) : box.preferred;
        const outer = clamp(base, box) + margins(box);
        content = onMainAxis ? content + outer : Math.max(content, outer);
    }
    if (onMainAxis) content += Math.max(0, children.length - 1) * (item.source.style.gap ?? 0);
    target.preferred = target.specified ?? Math.max(0, content) + target.paddingStart + target.paddingEnd;
}

function preferredSize(item: Item, dimension: Dimension, available: number) {
    const box = item[dimension];
    if (dimension === "width" && item.source.fullWidth === true) return Math.max(0, available - margins(box));
    return box.preferred;
}

interface FlexibleItem {
    box: Axis;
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

function remainingSpace(items: readonly FlexibleItem[], available: number) {
    let remaining = available;
    for (const item of items) remaining -= item.frozen ? item.target : item.base;
    return remaining;
}

function resolveWeights(items: readonly FlexibleItem[], grow: boolean) {
    let factors = 0, weights = 0;
    for (const item of items) {
        if (item.frozen) continue;
        factors += grow ? item.grow : item.shrink;
        weights += grow ? item.grow : item.shrink * innerSize(item.base, item.box);
    }
    return { factors, weights };
}

/** Return true when all remaining targets fit their bounds or settle in one clamp. */
function distribute(items: readonly FlexibleItem[], space: FlexSpace) {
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
        item.target = clamp(proposed, item.box);
        item.violation = item.target - proposed;
        totalViolation += item.violation;
    }
    if (!Number.isFinite(totalViolation) || totalViolation === 0) return true;
    for (const item of items) {
        if (!item.frozen && (totalViolation > 0 ? item.violation > 0 : item.violation < 0)) item.frozen = true;
    }
    return false;
}

function resolveMainAxis(children: readonly Item[], dimension: Dimension, inner: number, gap: number) {
    let available = inner - gap * Math.max(0, children.length - 1);
    let hypotheticalTotal = 0;
    const items: FlexibleItem[] = [];
    for (const child of children) {
        const box = child[dimension];
        const base = flexBasis(child, preferredSize(child, dimension, inner));
        const hypothetical = clamp(base, box);
        hypotheticalTotal += hypothetical;
        available -= margins(box);
        items.push({
            box, base, hypothetical,
            grow: child.source.style.flexGrow ?? 0,
            shrink: child.source.style.flexShrink ?? 1,
            target: hypothetical, violation: 0, frozen: false,
        });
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

function alignedOffset(alignment: FlexAlignment | FlexStyle["justifyContent"], space: number) {
    if (alignment === "center") return space / 2;
    if (alignment === "flex-end") return space;
    return 0;
}

function positionMain(item: Item, children: readonly Item[], dimension: Dimension, inner: number) {
    const { gap = 0, justifyContent } = item.source.style;
    const sizes = resolveMainAxis(children, dimension, inner, gap);
    let space = inner - gap * Math.max(0, children.length - 1);
    for (const child of sizes) space -= child.target + margins(child.box);
    let cursor = item[dimension].paddingStart + alignedOffset(justifyContent, space);
    const between = justifyContent === "space-between" && children.length > 1
        ? Math.max(0, space) / (children.length - 1) : 0;

    for (let index = 0; index < children.length; index++) {
        const { target, box } = sizes[index];
        cursor += box.marginStart;
        positionAxis(children[index], dimension, target, cursor);
        cursor += target + box.marginEnd + gap + between;
    }
}

function positionCross(item: Item, children: readonly Item[], dimension: Dimension, inner: number) {
    const containerAlignment = item.source.style.alignItems ?? "stretch";
    for (const child of children) {
        const box = child[dimension];
        const self = child.source.style.alignSelf;
        const alignment = self === undefined || self === "auto" ? containerAlignment : self;
        const available = inner - margins(box);
        const preferred = alignment === "stretch" && box.specified === undefined ? Math.max(0, available)
            : preferredSize(child, dimension, inner);
        const target = clamp(preferred, box);
        const offset = alignedOffset(alignment, available - target);
        positionAxis(child, dimension, target, item[dimension].paddingStart + box.marginStart + offset);
    }
}

function positionAxis(item: Item, dimension: Dimension, assigned: number | undefined, start: number) {
    const axis = item[dimension];
    const size = clamp(assigned ?? axis.preferred, axis);
    const { rect } = item.result;
    rect[dimension] = size;
    if (dimension === "width") rect.x = start;
    else rect.y = start;

    const { children } = item;
    if (children === undefined || children.length === 0) return;
    const inner = innerSize(size, axis);
    if (dimension === item.main) positionMain(item, children, dimension, inner);
    else positionCross(item, children, dimension, inner);
}

/** Calculate parent-local rectangles for a resolved, in-flow snapshot. */
export function solveFlex(this: void, root: FlexNode, assigned?: Partial<LayoutSize>): FlexLayout {
    const item = prepare(root);
    measureAxis(item, "width");
    positionAxis(item, "width", assigned?.width, 0);
    measureAxis(item, "height");
    positionAxis(item, "height", assigned?.height, 0);
    return item.result;
}
