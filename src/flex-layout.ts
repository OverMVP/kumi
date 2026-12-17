import { relativeLength, resolveLayoutLength, resolveRelative, type LayoutLength, type RelativeLength } from "./layout-length";
import type { GridTrack } from "./grid-tracks";
import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "./owned-collections";
import { clamp, innerSize, margins, axisGap, lineGap, alignedOffset, distributedGap } from "./layout-geometry";
import {
    type GridCell, type Grid, prepareGrid, minContentBox, measureGridTracks, measureGridSize,
    repeatColumns, gridAxis, fractionUnit, trackGaps, trackSize,
} from "./layout-grid";
import { type FlexibleItem, automaticMinimum, flexBasis, resolveMainAxis, axisWithBasis, preferredSize } from "./layout-flex";

export { layoutPercent, resolveLayoutLength, type LayoutLength } from "./layout-length";

type FlexAlignment = "flex-start" | "flex-end" | GridAlignment;
export type Distribution = FlexAlignment | "space-between" | "space-around" | "space-evenly";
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

export type Dimension = keyof LayoutSize;

export interface Axis {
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

export interface Item {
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
