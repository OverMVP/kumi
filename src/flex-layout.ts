import { relativeLength, resolveLayoutLength, resolveRelative, type LayoutLength, type RelativeLength } from "./layout-length";
export { layoutPercent, resolveLayoutLength, type LayoutLength } from "./layout-length";
import type { GridTrack } from "./grid-tracks";
import { ownedArray, type OwnedArray, type OwnedLuaArray, type OwnedReadonlyArray, type OwnedRecord } from "./owned-collections";

type FlexAlignment = "flex-start" | "flex-end" | GridAlignment;
type Distribution = FlexAlignment | "space-between" | "space-around" | "space-evenly";
type Insets = number | readonly [number, number] | readonly [number, number, number]
    | readonly [number, number, number, number];

type Size = LayoutLength | "auto";
type IntrinsicWidth = "fit-content" | "min-content" | "max-content";

export interface FlexStyle {
    width?: Size | IntrinsicWidth;
    height?: Size;
    minWidth?: LayoutLength;
    minHeight?: LayoutLength;
    maxWidth?: LayoutLength;
    maxHeight?: LayoutLength;
    padding?: Insets;
    margin?: Insets;
    gap?: number;
    flexDirection?: "row" | "column" | "row-reverse" | "column-reverse";
    order?: number;
    aspectRatio?: number;
    flexWrap?: "nowrap" | "wrap";
    justifyContent?: Distribution;
    alignContent?: Distribution;
    alignItems?: FlexAlignment;
    alignSelf?: FlexAlignment | "auto";
    flexBasis?: Size;
    flexGrow?: number;
    flexShrink?: number;
}

type GridAlignment = "start" | "center" | "end" | "stretch";

/** CSS display. `block` stacks block-level children and gathers inline-level runs into wrapping line boxes. */
export type LayoutDisplay = "flex" | "grid" | "block" | "inline" | "inline-block";

/** CSS position. `relative` shifts the laid-out box; `absolute` leaves the flow and is placed in this parent's box. */
export type LayoutPosition = "static" | "relative" | "absolute";

export interface LayoutStyle extends Omit<FlexStyle, "alignItems"> {
    display?: LayoutDisplay;
    position?: LayoutPosition;
    top?: LayoutLength;
    right?: LayoutLength;
    bottom?: LayoutLength;
    left?: LayoutLength;
    alignItems?: FlexStyle["alignItems"] | "start" | "end";
    justifyItems?: GridAlignment;
    justifySelf?: GridAlignment | "auto";
    gridAutoRows?: readonly GridTrack[];
    gridTemplateColumns?: readonly GridTrack[];
    gridTemplateRows?: readonly GridTrack[];
    rowGap?: number;
    columnGap?: number;
    gridColumn?: number;
    gridRow?: number;
    gridColumnStart?: number;
    gridRowStart?: number;
    gridArea?: string;
    gridTemplateAreas?: {
        readonly columns: number;
        readonly rows: number;
        readonly slots: Readonly<Record<string, Readonly<GridCell> | undefined>>;
    };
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
    style: LayoutStyle;
    children?: readonly FlexNode[];
    /** Content size at natural width, or at the given inner width for height measurement. */
    measure?(this: void, width?: number): LayoutSize;
    /** Optional minimum content width for a grid track with an automatic minimum. */
    minContentWidth?(this: void): number | undefined;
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
    minimumPercent?: RelativeLength;
    maximumPercent?: RelativeLength;
    specified?: number;
    intrinsic?: IntrinsicWidth;
    /** A percentage size, resolved against the parent's content box during placement. */
    percent?: RelativeLength;
    preferred: number;
}

interface Item {
    source: FlexNode;
    main: Dimension;
    width: Axis;
    height: Axis;
    /** In-flow children; a block parent's inline runs are wrapped in anonymous line boxes. */
    children?: OwnedArray<Item>;
    /** Absolutely positioned children, placed in this item's box after its flow. */
    absolutes?: OwnedArray<Item>;
    grid?: Grid;
    /** Block flow: siblings' vertical margins collapse, children neither grow nor shrink. */
    block?: boolean;
    /** Wrapping row: the children's indices per line, set by the width pass. */
    lines?: OwnedArray<OwnedArray<number>>;
    /** An anonymous line box: its children's rects are moved into the block parent's space. */
    anonymous?: boolean;
    result: { rect: LayoutRect; children: OwnedArray<FlexLayout> };
    flexible?: FlexibleItem;
}

const zeroEdges = [0, 0, 0, 0] as const;

function edges(insets: Insets = 0): readonly [number, number, number, number] {
    if (insets === 0) return zeroEdges;
    if (typeof insets === "number") return [insets, insets, insets, insets];
    const [top, right, bottom = top, left = right] = insets;
    return [top, right, bottom, left];
}

export function isIntrinsicWidth(this: void, value: unknown): value is IntrinsicWidth {
    return value === "fit-content" || value === "min-content" || value === "max-content";
}

function resetAxis(box: Axis, size: Size | IntrinsicWidth | undefined, minimum: LayoutLength | undefined, maximum: LayoutLength | undefined,
    paddingStart: number, paddingEnd: number, marginStart: number, marginEnd: number) {
    if (typeof minimum === "object") minimum = resolveLayoutLength(minimum) ?? minimum;
    if (typeof maximum === "object") maximum = resolveLayoutLength(maximum) ?? maximum;
    if (typeof size === "object") size = resolveLayoutLength(size) ?? size;
    const floor = Math.max(paddingStart + paddingEnd, typeof minimum === "number" ? minimum : 0);
    box.paddingStart = paddingStart;
    box.paddingEnd = paddingEnd;
    box.marginStart = marginStart;
    box.marginEnd = marginEnd;
    box.minimum = floor;
    box.maximum = Math.max(floor, typeof maximum === "number" ? maximum : Infinity);
    box.minimumPercent = relativeLength(minimum);
    box.maximumPercent = relativeLength(maximum);
    box.specified = typeof size === "number" ? size : undefined;
    box.intrinsic = isIntrinsicWidth(size) ? size : undefined;
    box.percent = relativeLength(size);
    box.preferred = 0;
}

function axisWithBasis(box: Axis, basis: number | undefined): Axis {
    if (basis === undefined || box.minimumPercent === undefined && box.maximumPercent === undefined) return box;
    const minimum = box.minimumPercent === undefined ? box.minimum : Math.max(box.minimum, resolveRelative(box.minimumPercent, basis));
    const maximum = box.maximumPercent === undefined ? box.maximum : resolveRelative(box.maximumPercent, basis);
    return { ...box as OwnedRecord<Axis>, minimum, maximum: Math.max(minimum, maximum) };
}

function clamp(size: number, axis: Axis, minimum = axis.minimum) {
    return Math.max(minimum, Math.min(axis.maximum, size));
}

function innerSize(size: number, axis: Axis) {
    return Math.max(0, size - axis.paddingStart - axis.paddingEnd);
}

function margins(axis: Axis) {
    return axis.marginStart + axis.marginEnd;
}

function inlineLevel(node: FlexNode) {
    return node.style.display === "inline" || node.style.display === "inline-block";
}

function blockContainer(style: LayoutStyle) {
    return style.display === "block" || style.display === "inline" || style.display === "inline-block";
}

/** The anonymous box CSS wraps around a run of inline-level children of a block: one wrapping row, bottoms aligned. */
const lineBox: FlexNode = { style: { display: "flex", flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end" } };
const idleSource: FlexNode = { style: {} };

interface LayoutWorkspace {
    items: OwnedArray<Item>;
    used: number;
}

function prepare(source: FlexNode, workspace?: LayoutWorkspace, anonymous?: OwnedArray<Item>): Item {
    const { style } = source;
    const [top, right, bottom, left] = edges(style.padding);
    const [marginTop, marginRight, marginBottom, marginLeft] = edges(style.margin);
    const block = anonymous === undefined && blockContainer(style);
    // Each slot is private to one traversal. A slot can change roles between
    // passes (leaf, grid, inline run, absolute), so reset all derived state.
    let item = workspace === undefined ? undefined : workspace.items[workspace.used];
    if (workspace !== undefined) workspace.used++;
    if (item === undefined) {
        item = {
            source, main: "width", width: {} as Axis, height: {} as Axis,
            result: { rect: { x: 0, y: 0, width: 0, height: 0 }, children: ownedArray<FlexLayout>() },
        };
        if (workspace !== undefined) workspace.items.push(item);
    }
    item.source = source;
    item.main = block || style.flexDirection === "column" || style.flexDirection === "column-reverse" ? "height" : "width";
    resetAxis(item.width, style.width, style.minWidth, style.maxWidth, left, right, marginLeft, marginRight);
    resetAxis(item.height, style.height, style.minHeight, style.maxHeight, top, bottom, marginTop, marginBottom);
    if (style.aspectRatio !== undefined && item.height.specified !== undefined && (style.width === undefined || style.width === "auto")) {
        item.width.specified = clamp(item.height.specified, item.height) * style.aspectRatio;
    }
    item.lines = undefined;
    item.block = block;
    item.anonymous = anonymous !== undefined;
    let children = anonymous;
    let absolutes: OwnedArray<Item> | undefined;
    const results = item.result.children;
    results.length = 0;
    if (anonymous !== undefined) {
        for (const child of anonymous) results.push(child.result);
    } else if (source.children !== undefined) {
        const flow = item.children ?? ownedArray<Item>();
        flow.length = 0;
        let run: OwnedArray<Item> | undefined;
        for (const child of source.children as OwnedReadonlyArray<FlexNode>) {
            const prepared = prepare(child, workspace);
            results.push(prepared.result);
            if (child.style.position === "absolute") {
                if (absolutes === undefined) {
                    absolutes = item.absolutes ?? ownedArray<Item>();
                    absolutes.length = 0;
                }
                absolutes.push(prepared);
                continue;
            }
            if (block && inlineLevel(child)) {
                (run ??= ownedArray<Item>()).push(prepared);
                continue;
            }
            if (run !== undefined) flow.push(prepare(lineBox, workspace, run));
            run = undefined;
            // Sort only the flow references. Results and native children keep their source indices.
            let at = flow.length;
            if (!block) {
                const order = child.style.order ?? 0;
                while (at > 0 && (flow[at - 1].source.style.order ?? 0) > order) {
                    flow[at] = flow[at - 1];
                    at--;
                }
            }
            flow[at] = prepared;
        }
        if (run !== undefined) flow.push(prepare(lineBox, workspace, run));
        children = flow;
    }
    item.children = children;
    item.absolutes = absolutes;
    item.grid = children !== undefined && style.display === "grid" ? prepareGrid(style, children, item.grid,
        item.width.specified === undefined ? undefined : innerSize(clamp(item.width.specified, item.width), item.width)) : undefined;
    return item;
}

/** Anonymous line boxes are not in the result: move their children's rects into the block parent's space. */
function settleAnonymous(item: Item) {
    // Drop the snapshot and any native measurement callbacks before caching the item.
    item.source = idleSource;
    if (item.children !== undefined) for (const child of item.children) {
        if (child.anonymous) {
            const { x, y } = child.result.rect;
            for (const inline of child.children!) {
                inline.result.rect.x += x;
                inline.result.rect.y += y;
                settleAnonymous(inline);
            }
        } else settleAnonymous(child);
    }
    if (item.absolutes !== undefined) for (const child of item.absolutes) settleAnonymous(child);
}

function flexBasis(item: Item, preferred: number, available?: number) {
    return resolveLayoutLength(item.source.style.flexBasis, available) ?? preferred;
}

function measureLeaf(item: Item, dimension: Dimension) {
    const target = item[dimension];
    const width = dimension === "height" ? innerSize(item.result.rect.width, item.width) : undefined;
    const measure = item.source.measure;
    const measured = measure === undefined ? 0 : measure(width)[dimension] ?? 0;
    return measured + target.paddingStart + target.paddingEnd;
}

function measureAxis(item: Item, dimension: Dimension) {
    if (dimension === "height" && item.source.style.aspectRatio !== undefined
        && item.height.specified === undefined && item.height.percent === undefined) {
        item.height.specified = item.result.rect.width / item.source.style.aspectRatio;
    }
    measurePreferred(item, dimension);
    if (item[dimension].intrinsic === "min-content") item.width.preferred = minContentBox(item);
}

function measurePreferred(item: Item, dimension: Dimension) {
    const { children } = item;
    const target = item[dimension];
    if (children === undefined) {
        target.preferred = target.specified ?? measureLeaf(item, dimension);
        return;
    }

    const { grid } = item;
    if (grid !== undefined) {
        for (const child of children) measureAxis(child, dimension);
        measureGridTracks(grid, children, dimension);
        target.preferred = target.specified ?? measureGridSize(grid, children, dimension) + target.paddingStart + target.paddingEnd;
        return;
    }

    const onMainAxis = item.main === dimension;
    let content = 0;
    for (const child of children) measureAxis(child, dimension);
    if (onMainAxis && item.block) content = blockExtent(children, dimension, child => clamp(child[dimension].preferred, child[dimension]));
    else if (!onMainAxis && item.lines !== undefined) content = wrappedExtent(item, children, dimension, child => child[dimension].preferred);
    else {
        for (const child of children) {
            const box = child[dimension];
            const minimum = onMainAxis ? automaticMinimum(child, dimension, box) : box.minimum;
            const base = onMainAxis ? flexBasis(child, box.preferred) : box.preferred;
            const outer = clamp(base, box, minimum) + margins(box);
            content = onMainAxis ? content + outer : Math.max(content, outer);
        }
        if (onMainAxis) content += Math.max(0, children.length - 1) * axisGap(item, dimension);
    }
    target.preferred = target.specified ?? Math.max(0, content) + target.paddingStart + target.paddingEnd;
}

/** A block's children stacked with collapsed sibling margins: the larger of two touching margins applies. */
function blockExtent(children: OwnedReadonlyArray<Item>, dimension: Dimension, size: (this: void, child: Item) => number) {
    let extent = 0, previous: number | undefined;
    for (const child of children) {
        const box = child[dimension];
        extent += (previous === undefined ? box.marginStart : Math.max(previous, box.marginStart)) + size(child);
        previous = box.marginEnd;
    }
    return extent + (previous ?? 0);
}

function axisGap(item: Item, dimension: Dimension) {
    const style = item.source.style;
    return (dimension === "width" ? style.columnGap : style.rowGap) ?? style.gap ?? 0;
}

function lineGap(item: Item) {
    return item.source.style.rowGap ?? item.source.style.gap ?? 0;
}

/** The height of a wrapping row's lines: each line as tall as its tallest item. */
function wrappedExtent(item: Item, children: OwnedReadonlyArray<Item>, dimension: Dimension, size: (this: void, child: Item) => number) {
    const lines = item.lines ?? [];
    let extent = 0;
    for (const line of lines) {
        let tallest = 0;
        for (const index of line) {
            const child = children[index];
            tallest = Math.max(tallest, clamp(size(child), child[dimension]) + margins(child[dimension]));
        }
        extent += tallest;
    }
    return extent + Math.max(0, lines.length - 1) * lineGap(item);
}

function preferredSize(item: Item, dimension: Dimension, available: number) {
    const box = item[dimension];
    if (dimension === "width" && item.source.fullWidth === true) return Math.max(0, available - margins(box));
    if (box.percent !== undefined) return resolveRelative(box.percent, available);
    if (box.intrinsic === "fit-content") return Math.min(box.preferred, Math.max(minContentBox(item), available - margins(box)));
    return box.preferred;
}

interface FlexibleItem {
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
function automaticMinimum(child: Item, dimension: Dimension, box: Axis): number {
    if (dimension !== "height" || child.source.style.minHeight !== undefined) return box.minimum;
    if (box.specified === undefined && child.children === undefined) return box.minimum;
    return clamp(box.preferred, box);
}

function resolveMainAxis(children: OwnedReadonlyArray<Item>, dimension: Dimension, inner: number, gap: number, block = false,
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

function alignedOffset(alignment: Distribution | undefined, space: number, count = 1) {
    if (alignment === "center") return space / 2;
    if (alignment === "flex-end" || alignment === "end") return space;
    if (alignment === "space-around" && count > 0) return Math.max(0, space) / (2 * count);
    if (alignment === "space-evenly") return Math.max(0, space) / (count + 1);
    return 0;
}

function distributedGap(alignment: Distribution | undefined, space: number, count: number) {
    if (space <= 0 || count < 2) return 0;
    if (alignment === "space-between") return space / (count - 1);
    if (alignment === "space-around") return space / count;
    if (alignment === "space-evenly") return space / (count + 1);
    return 0;
}

function positionRun(item: Item, children: OwnedReadonlyArray<Item>, dimension: Dimension, inner: number, basis?: number) {
    const gap = axisGap(item, dimension);
    const justifyContent = item.source.style.justifyContent;
    const sizes = resolveMainAxis(children, dimension, inner, gap, false, basis);
    let space = inner - gap * Math.max(0, children.length - 1);
    for (const child of sizes) space -= child.target + margins(child.box);
    const direction = item.source.style.flexDirection;
    const reverse = direction === "row-reverse" || direction === "column-reverse";
    const offset = reverse && justifyContent === "start" ? space : reverse && justifyContent === "end" ? 0
        : alignedOffset(justifyContent, space, children.length);
    let cursor = item[dimension].paddingStart + (reverse ? inner - offset : offset);
    const between = distributedGap(justifyContent, space, children.length);

    for (let index = 0; index < children.length; index++) {
        const { target, box } = sizes[index];
        cursor += reverse ? -box.marginEnd - target : box.marginStart;
        positionAxis(children[index], dimension, target, cursor, box, inner);
        cursor += reverse ? -box.marginStart - gap - between : target + box.marginEnd + gap + between;
    }
}

/** Block flow: children top to bottom at their own size, touching sibling margins collapsed. */
function positionBlock(item: Item, children: OwnedReadonlyArray<Item>, dimension: Dimension, inner: number) {
    const sizes = resolveMainAxis(children, dimension, inner, 0, true);
    let cursor = item[dimension].paddingStart;
    let previous: number | undefined;
    for (let index = 0; index < children.length; index++) {
        const { target, box } = sizes[index];
        cursor += previous === undefined ? box.marginStart : Math.max(previous, box.marginStart);
        positionAxis(children[index], dimension, target, cursor, box, inner);
        cursor += target;
        previous = box.marginEnd;
    }
}

/** A wrapping row: break the children into lines that fit, then lay out each line as its own run. */
function positionWrapped(item: Item, children: OwnedReadonlyArray<Item>, dimension: Dimension, inner: number, basis?: number) {
    const gap = axisGap(item, dimension);
    const lines = ownedArray<OwnedArray<number>>();
    let line = ownedArray<number>();
    let used = 0;
    for (let index = 0; index < children.length; index++) {
        const child = children[index];
        const box = axisWithBasis(child[dimension], inner);
        const outer = clamp(flexBasis(child, preferredSize(child, dimension, inner), basis), box) + margins(box);
        if (line.length > 0 && used + gap + outer > inner + 0.001) {
            lines.push(line);
            line = ownedArray<number>();
            used = 0;
        }
        used += (line.length > 0 ? gap : 0) + outer;
        line.push(index);
    }
    if (line.length > 0) lines.push(line);
    item.lines = lines;
    for (const indices of lines) positionRun(item, indices.map(index => children[index]) as OwnedArray<Item>, dimension, inner, basis);
}

function positionMain(item: Item, children: OwnedReadonlyArray<Item>, dimension: Dimension, inner: number, definite: boolean) {
    const basis = definite ? inner : undefined;
    if (item.block) positionBlock(item, children, dimension, inner);
    else if (item.source.style.flexWrap === "wrap") positionWrapped(item, children, dimension, inner, basis);
    else positionRun(item, children, dimension, inner, basis);
}

function positionAligned(child: Item, dimension: Dimension, start: number, inner: number,
    alignment: GridAlignment | FlexAlignment, basis = inner) {
    const box = axisWithBasis(child[dimension], basis);
    const available = inner - margins(box);
    const preferred = alignment === "stretch" && box.specified === undefined && box.percent === undefined && box.intrinsic === undefined ? Math.max(0, available)
        : preferredSize(child, dimension, basis);
    const target = clamp(preferred, box);
    const offset = alignedOffset(alignment, available - target);
    positionAxis(child, dimension, target, start + box.marginStart + offset, box, inner);
}

function crossAlignment(item: Item, child: Item): GridAlignment | FlexAlignment {
    // A block's children fill its width unless they set one, as block boxes do.
    if (item.block) return "stretch";
    const self = child.source.style.alignSelf;
    return self === undefined || self === "auto" ? item.source.style.alignItems ?? "stretch" : self;
}

function positionCross(item: Item, children: OwnedReadonlyArray<Item>, dimension: Dimension, inner: number) {
    const start = item[dimension].paddingStart;
    if (item.lines === undefined) {
        for (const child of children) positionAligned(child, dimension, start, inner, crossAlignment(item, child));
        return;
    }
    const alignment = item.source.style.alignContent;
    const count = item.lines.length;
    let space = 0;
    if (alignment !== undefined) {
        space = inner - wrappedExtent(item, children, dimension, child => preferredSize(child, dimension, inner));
    }
    const stretch = alignment === "stretch" && count > 0 ? Math.max(0, space) / count : 0;
    const between = lineGap(item) + distributedGap(alignment, space, count);
    let cursor = start + alignedOffset(alignment, space, count);
    for (const line of item.lines) {
        let tallest = 0;
        for (const index of line) {
            const child = children[index];
            const box = axisWithBasis(child[dimension], inner);
            tallest = Math.max(tallest, clamp(preferredSize(child, dimension, inner), box) + margins(box));
        }
        tallest += stretch;
        for (const index of line) positionAligned(children[index], dimension, cursor, tallest, crossAlignment(item, children[index]), inner);
        cursor += tallest + between;
    }
}

/** Absolutely positioned children: insets from this item's box, stretched between two insets when sized auto. */
function positionAbsolutes(item: Item, dimension: Dimension, size: number) {
    if (item.absolutes === undefined) return;
    for (const child of item.absolutes) {
        measureAxis(child, dimension);
        const box = axisWithBasis(child[dimension], size);
        const style = child.source.style;
        const start = resolveLayoutLength(dimension === "width" ? style.left : style.top, size, true);
        const end = resolveLayoutLength(dimension === "width" ? style.right : style.bottom, size, true);
        const available = size - (start ?? 0) - (end ?? 0);
        let target = box.intrinsic !== undefined ? preferredSize(child, dimension, available)
            : box.specified ?? (box.percent !== undefined ? resolveRelative(box.percent, size)
                : start !== undefined && end !== undefined ? available - margins(box) : box.preferred);
        target = clamp(target, box);
        const at = start !== undefined ? start + box.marginStart
            : end !== undefined ? size - end - box.marginEnd - target : item[dimension].paddingStart + box.marginStart;
        positionAxis(child, dimension, target, at, box);
    }
}

function relativeOffset(item: Item, dimension: Dimension, basis?: number) {
    const style = item.source.style;
    if (style.position !== "relative") return 0;
    return resolveLayoutLength(dimension === "width" ? style.left : style.top, basis, true)
        ?? -(resolveLayoutLength(dimension === "width" ? style.right : style.bottom, basis, true) ?? 0);
}

interface GridCell {
    column: number;
    row: number;
    span: number;
    rowSpan: number;
}

interface Track {
    definition: GridTrack;
    base: number;
    start: number;
    size: number;
    content: number;
}

interface TrackAxis {
    tracks: OwnedArray<Track>;
    spanning: OwnedArray<number>;
    gap: number;
    intrinsicUnit: number;
}

interface Grid {
    responsive?: Extract<GridTrack, { kind: "fraction" }>;
    columns: TrackAxis;
    rows: TrackAxis;
    cells: OwnedArray<GridCell>;
}

const autoTrack: GridTrack = { kind: "auto" };

function trackAxis(): TrackAxis {
    return { tracks: ownedArray<Track>(), spanning: ownedArray<number>(), gap: 0, intrinsicUnit: 0 };
}

function resetTracks(axis: TrackAxis, template: OwnedReadonlyArray<GridTrack> | undefined, count: number,
    gap: number, implicit?: OwnedReadonlyArray<GridTrack>) {
    const tracks = axis.tracks;
    const explicit = template?.length ?? 0;
    const length = Math.max(explicit, count);
    axis.gap = gap;
    axis.intrinsicUnit = 0;
    for (let i = 0; i < length; i++) {
        const definition = i < explicit ? template![i]
            : implicit !== undefined && implicit.length > 0 ? implicit[(i - explicit) % implicit.length] : autoTrack;
        const base = definition.kind === "fixed" ? definition.size
            : definition.kind === "fraction" ? definition.minimum ?? 0 : 0;
        const track = tracks[i];
        if (track === undefined) tracks.push({ definition, base, start: 0, size: 0, content: 0 });
        else {
            track.definition = definition;
            track.base = base;
            track.start = 0;
            track.size = 0;
            track.content = 0;
        }
    }
    while (tracks.length > length) tracks.pop();
}

// Only multi-track items need ordering. Insert equal spans in source order without a sort closure.
function addSpan(axis: TrackAxis, cells: OwnedReadonlyArray<GridCell>, index: number, key: "span" | "rowSpan") {
    const span = cells[index][key];
    if (span <= 1) return;
    const list = axis.spanning;
    let at = list.length;
    while (at > 0 && cells[list[at - 1]][key] > span) {
        list[at] = list[at - 1];
        at--;
    }
    list[at] = index;
}

// A rectangle list avoids allocating a sparse matrix for a single item placed on a distant line.
function occupiedUntil(cells: OwnedReadonlyArray<GridCell>, item: GridCell, column: number, row: number) {
    let next = column;
    for (const cell of cells) {
        if (cell === item || cell.column < 0 || cell.row < 0) continue;
        if (column < cell.column + cell.span && cell.column < column + item.span
            && row < cell.row + cell.rowSpan && cell.row < row + item.rowSpan) {
            next = Math.max(next, cell.column + cell.span);
        }
    }
    return next;
}

function placeGrid(cells: OwnedReadonlyArray<GridCell>, columns: number, complex: boolean) {
    // Both lines explicit: already placed. Then place items locked to a given row.
    if (complex) for (const cell of cells) {
        if (cell.row < 0 || cell.column >= 0) continue;
        let column = 0;
        for (;;) {
            const next = occupiedUntil(cells, cell, column, cell.row);
            if (next === column) break;
            column = next;
        }
        cell.column = column;
        columns = Math.max(columns, column + cell.span);
    }
    let row = 0, column = 0;
    for (const cell of cells) {
        if (cell.row >= 0) continue;
        if (cell.column >= 0) {
            if (cell.column < column) row++;
            column = cell.column;
            while (occupiedUntil(cells, cell, column, row) !== column) row++;
        } else {
            for (;;) {
                if (column + cell.span > columns) {
                    row++;
                    column = 0;
                }
                if (!complex) break;
                const next = occupiedUntil(cells, cell, column, row);
                if (next === column) break;
                column = next;
            }
            cell.column = column;
        }
        cell.row = row;
        column += cell.span;
    }
    return columns;
}

function repeatColumns(track: Extract<GridTrack, { kind: "fraction" }>, width: number, gap: number, items: number) {
    const capacity = Math.floor((width + gap) / (track.minimum! + gap));
    return Math.max(1, Math.min(1024, capacity, track.repeat === "auto-fit" ? items : 1024));
}

function prepareGrid(style: LayoutStyle, children: OwnedReadonlyArray<Item>, previous?: Grid, width?: number): Grid {
    const grid = previous ?? { columns: trackAxis(), rows: trackAxis(), cells: ownedArray<GridCell>() };
    const cells = grid.cells;
    grid.columns.spanning.length = 0;
    grid.rows.spanning.length = 0;
    const columnTracks = style.gridTemplateColumns as OwnedReadonlyArray<GridTrack> | undefined;
    const areas = style.gridTemplateAreas;
    const first = columnTracks?.[0];
    const gap = style.columnGap ?? style.gap ?? 0;
    grid.responsive = first?.kind === "fraction" && first.repeat !== undefined && areas === undefined ? first : undefined;
    let columns = Math.max(areas?.columns ?? 1, columnTracks === undefined ? 0 : columnTracks.length);
    let complex = false;
    while (cells.length > children.length) cells.pop();
    for (let i = 0; i < children.length; i++) {
        const child = children[i].source.style;
        let cell = cells[i];
        if (cell === undefined) {
            cell = { column: -1, row: -1, span: 1, rowSpan: 1 };
            cells.push(cell);
        }
        const area = areas !== undefined && child.gridArea !== undefined ? areas.slots[child.gridArea] : undefined;
        cell.column = child.gridColumnStart !== undefined ? child.gridColumnStart - 1 : area?.column ?? -1;
        cell.row = child.gridRowStart !== undefined ? child.gridRowStart - 1 : area?.row ?? -1;
        cell.span = child.gridColumn ?? area?.span ?? 1;
        cell.rowSpan = child.gridRow ?? area?.rowSpan ?? 1;
        if (cell.column >= 0 || cell.row >= 0 || cell.rowSpan > 1) complex = true;
        columns = Math.max(columns, Math.max(cell.column, 0) + cell.span);
        addSpan(grid.columns, cells, i, "span");
        addSpan(grid.rows, cells, i, "rowSpan");
    }
    // An indefinite grid contributes one minimum track until its parent assigns the width.
    if (complex || columns !== 1) grid.responsive = undefined;
    if (grid.responsive !== undefined && width !== undefined) columns = repeatColumns(grid.responsive, width, gap, children.length);
    columns = placeGrid(cells, columns, complex);
    let rows = areas?.rows ?? 0;
    for (const cell of cells) rows = Math.max(rows, cell.row + cell.rowSpan);
    resetTracks(grid.columns, columnTracks, columns, gap, grid.responsive !== undefined ? columnTracks : undefined);
    resetTracks(grid.rows, style.gridTemplateRows as OwnedReadonlyArray<GridTrack> | undefined, rows, style.rowGap ?? style.gap ?? 0,
        style.gridAutoRows as OwnedReadonlyArray<GridTrack> | undefined);
    return grid;
}

function preferredContribution(item: Item, dimension: Dimension) {
    const box = item[dimension];
    return clamp(box.preferred, box) + margins(box);
}

/** The min-content width of a box's content, as CSS computes it: wrapping text gives way, so a column of cards with
 *  long notes does not stretch its grid track to the notes' single-line width. */
function minContent(item: Item): number {
    const box = item.width;
    if (box.specified !== undefined) return box.specified;
    const own = item.source.minContentWidth?.();
    const { children } = item;
    if (children === undefined) return own ?? box.preferred;
    if (own !== undefined) return own;
    const padding = box.paddingStart + box.paddingEnd;
    if (children.length === 0) return padding;
    const outer = (child: Item) => Math.max(child.width.minimum, minContent(child)) + margins(child.width);
    if (item.grid !== undefined) {
        const grid = item.grid;
        for (const track of grid.columns.tracks) track.content = 0;
        for (let i = 0; i < grid.cells.length; i++) {
            const cell = grid.cells[i];
            const track = grid.columns.tracks[cell.column];
            if (cell.span === 1 && track.definition.kind !== "fixed") track.content = Math.max(track.content, outer(children[i]));
        }
        let sum = trackGaps(grid.columns);
        for (const track of grid.columns.tracks) sum += track.definition.kind === "fixed" ? track.definition.size : track.content;
        return sum + padding;
    }
    if (item.main === "width" && item.source.style.flexWrap !== "wrap") {
        let sum = Math.max(0, children.length - 1) * axisGap(item, "width");
        for (const child of children) sum += outer(child);
        return sum + padding;
    }
    let widest = 0;
    for (const child of children) widest = Math.max(widest, outer(child));
    return widest + padding;
}

function minContentBox(item: Item): number {
    if (item.children !== undefined) return minContent(item);
    const own = item.source.minContentWidth?.();
    return own === undefined ? item.width.preferred : own + item.width.paddingStart + item.width.paddingEnd;
}

function minimumContribution(item: Item, dimension: Dimension) {
    const box = item[dimension];
    const explicitMinimum = dimension === "width" ? item.source.style.minWidth : item.source.style.minHeight;
    if (explicitMinimum !== undefined) return box.minimum + margins(box);
    if (dimension === "width" && box.specified === undefined) {
        const minimum = item.children === undefined ? item.source.minContentWidth?.() : minContent(item) - box.paddingStart - box.paddingEnd;
        if (minimum !== undefined) return clamp(minimum + box.paddingStart + box.paddingEnd, box) + margins(box);
    }
    return preferredContribution(item, dimension);
}

function growIntrinsicSpan(axis: TrackAxis, child: Item, cell: GridCell, dimension: Dimension) {
    const column = dimension === "width" ? cell.column : cell.row;
    const span = dimension === "width" ? cell.span : cell.rowSpan;
    let size = (span - 1) * axis.gap;
    let autos = 0, factors = 0;
    for (let index = column; index < column + span; index++) {
        const { base, definition } = axis.tracks[index];
        size += base;
        if (definition.kind === "auto") autos++;
        else if (definition.kind === "fraction" && definition.minimum === undefined) factors += definition.factor;
    }
    if (autos === 0 && factors === 0) return;
    const needed = autos > 0 ? preferredContribution(child, dimension) : minimumContribution(child, dimension);
    const deficit = needed - size;
    if (deficit <= 0) return;

    for (let index = column; index < column + span; index++) {
        const track = axis.tracks[index];
        const { definition } = track;
        if (autos > 0) {
            if (definition.kind === "auto") track.base += deficit / autos;
        } else if (definition.kind === "fraction" && definition.minimum === undefined) {
            track.base += deficit * (definition.factor / factors);
        }
    }
}

/** A smaller unit can only freeze more tracks at their minima. */
function fractionUnit(tracks: OwnedReadonlyArray<Track>, start: number, count: number, available: number, divisorFloor: number): number {
    let unit = Infinity;
    let previousCount = -1;
    for (;;) {
        let free = available, factors = 0, active = 0;
        for (let index = start; index < start + count; index++) {
            const { base, definition } = tracks[index];
            if (definition.kind === "fraction" && definition.factor > 0 && base / definition.factor <= unit) {
                factors += definition.factor;
                active++;
            } else free -= base;
        }

        if (factors === 0) return 0;
        if (active === previousCount) return unit;
        previousCount = active;
        unit = Math.max(0, free) / Math.max(divisorFloor, factors);
        if (!Number.isFinite(unit)) return unit;
    }
}

function trackSize(track: Track, unit: number) {
    const { definition, base } = track;
    if (definition.kind !== "fraction" || definition.factor === 0) return base;
    return Math.max(base, unit * definition.factor);
}

function gridAxis(grid: Grid, dimension: Dimension) {
    return dimension === "width" ? grid.columns : grid.rows;
}

function measureGridTracks(grid: Grid, children: OwnedReadonlyArray<Item>, dimension: Dimension) {
    const axis = gridAxis(grid, dimension);
    for (let index = 0; index < children.length; index++) {
        const { column, row, span } = grid.cells[index];
        if ((dimension === "width" ? span : grid.cells[index].rowSpan) > 1) continue;
        const track = axis.tracks[dimension === "width" ? column : row];
        if (track.definition.kind === "auto") {
            track.base = Math.max(track.base, preferredContribution(children[index], dimension));
        } else if (track.definition.kind === "fraction" && track.definition.minimum === undefined) {
            track.base = Math.max(track.base, minimumContribution(children[index], dimension));
        }
    }
    for (const index of axis.spanning) growIntrinsicSpan(axis, children[index], grid.cells[index], dimension);
}

function trackGaps(axis: TrackAxis) {
    return Math.max(0, axis.tracks.length - 1) * axis.gap;
}

function measureGridSize(grid: Grid, children: OwnedReadonlyArray<Item>, dimension: Dimension) {
    const axis = gridAxis(grid, dimension);
    let unit = 0;
    for (let index = 0; index < children.length; index++) {
        const { column, row, span } = grid.cells[index];
        const start = dimension === "width" ? column : row;
        const count = dimension === "width" ? span : grid.cells[index].rowSpan;
        const needed = preferredContribution(children[index], dimension) - (count - 1) * axis.gap;
        unit = Math.max(unit, fractionUnit(axis.tracks, start, count, needed, 0));
    }
    axis.intrinsicUnit = unit;
    let size = trackGaps(axis);
    for (const track of axis.tracks) size += trackSize(track, unit);
    return size;
}

function positionGrid(item: Item, grid: Grid, children: OwnedReadonlyArray<Item>, dimension: Dimension, inner: number, definite: boolean) {
    if (dimension === "width" && definite && grid.responsive !== undefined
        && repeatColumns(grid.responsive, inner, grid.columns.gap, children.length) !== grid.columns.tracks.length) {
        prepareGrid(item.source.style, children, grid, inner);
        measureGridTracks(grid, children, dimension);
    }
    const axis = gridAxis(grid, dimension);
    const unit = definite ? fractionUnit(axis.tracks, 0, axis.tracks.length, inner - trackGaps(axis), 1) : axis.intrinsicUnit;
    const horizontal = dimension === "width";
    const content = horizontal ? item.source.style.justifyContent : item.source.style.alignContent;
    const count = axis.tracks.length;
    let space = inner - trackGaps(axis);
    let autos = 0;
    for (const track of axis.tracks) {
        track.size = trackSize(track, unit);
        space -= track.size;
        if (track.definition.kind === "auto") autos++;
    }
    const stretch = content === "stretch" && autos > 0 ? Math.max(0, space) / autos : 0;
    const between = axis.gap + distributedGap(content, space, count);
    let cursor = item[dimension].paddingStart + alignedOffset(content, space, count);
    for (const track of axis.tracks) {
        track.start = cursor;
        if (track.definition.kind === "auto") track.size += stretch;
        cursor += track.size + between;
    }

    const alignment = (horizontal ? item.source.style.justifyItems : item.source.style.alignItems) ?? "stretch";
    for (let index = 0; index < children.length; index++) {
        const child = children[index];
        const { column, row, span, rowSpan } = grid.cells[index];
        const first = axis.tracks[horizontal ? column : row];
        const last = axis.tracks[horizontal ? column + span - 1 : row + rowSpan - 1];
        const cellSize = last.start + last.size - first.start;
        const self = horizontal ? child.source.style.justifySelf : child.source.style.alignSelf;
        positionAligned(child, dimension, first.start, cellSize, self === undefined || self === "auto" ? alignment : self);
    }
}


function positionAxis(item: Item, dimension: Dimension, assigned: number | undefined, start: number, axis = item[dimension], basis?: number) {
    const size = clamp(assigned ?? axis.preferred, axis);
    const { rect } = item.result;
    rect[dimension] = size;
    const at = start + relativeOffset(item, dimension, basis);
    if (dimension === "width") rect.x = at;
    else rect.y = at;

    const { children } = item;
    if (children !== undefined && children.length > 0) {
        const inner = innerSize(size, axis);
        const definite = assigned !== undefined || axis.specified !== undefined || size !== axis.preferred;
        if (item.grid !== undefined) {
            positionGrid(item, item.grid, children, dimension, inner, definite);
        } else if (dimension === item.main) positionMain(item, children, dimension, inner, definite);
        else positionCross(item, children, dimension, inner);
    }
    positionAbsolutes(item, dimension, size);
}

function solve(item: Item, assigned?: Partial<LayoutSize>, containing?: Partial<LayoutSize>): FlexLayout {
    const root = item.source;
    measureAxis(item, "width");
    positionAxis(item, "width", assigned?.width ?? resolveLayoutLength(root.style.width, containing?.width), 0,
        axisWithBasis(item.width, containing?.width), containing?.width);
    measureAxis(item, "height");
    positionAxis(item, "height", assigned?.height ?? resolveLayoutLength(root.style.height, containing?.height), 0,
        axisWithBasis(item.height, containing?.height), containing?.height);
    settleAnonymous(item);
    return item.result;
}

/** Calculate parent-local rectangles for a resolved snapshot: flow, block and grid children, relative shifts and
 *  absolutely positioned children. Results follow the source tree; anonymous line boxes are folded away. */
export function solveLayout(this: void, root: FlexNode, assigned?: Partial<LayoutSize>, containing?: Partial<LayoutSize>): FlexLayout {
    return solve(prepare(root), assigned, containing);
}

/** @internal One per native layout root. Consume the rectangles before the next solve. */
export function createLayoutSolver(this: void): typeof solveLayout {
    let idle: LayoutWorkspace | undefined;
    return (root, assigned, containing) => {
        // A measure callback can throw or start a nested solve. Only lend a completed workspace.
        const workspace = idle ?? { items: ownedArray<Item>(), used: 0 };
        idle = undefined;
        workspace.used = 0;
        const result = solve(prepare(root, workspace), assigned, containing);
        while (workspace.items.length > workspace.used) workspace.items.pop();
        idle = workspace;
        return result;
    };
}

export const solveFlex = solveLayout;
