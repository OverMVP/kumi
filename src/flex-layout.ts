import type { GridTrack } from "./grid-tracks";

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

type GridAlignment = "start" | "center" | "end" | "stretch";

export interface LayoutStyle extends Omit<FlexStyle, "alignItems"> {
    display?: "flex" | "grid";
    alignItems?: FlexStyle["alignItems"] | "start" | "end";
    justifyItems?: GridAlignment;
    gridTemplateColumns?: readonly GridTrack[];
    gridTemplateRows?: readonly GridTrack[];
    rowGap?: number;
    columnGap?: number;
    gridColumn?: number;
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
    specified?: number;
    preferred: number;
}

interface Item {
    source: FlexNode;
    main: Dimension;
    width: Axis;
    height: Axis;
    children?: Item[];
    grid?: Grid;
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
        grid: children !== undefined && style.display === "grid" ? prepareGrid(style, children) : undefined,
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

    const { grid } = item;
    if (grid !== undefined) {
        for (const child of children) measureAxis(child, dimension);
        measureGridTracks(grid, children, dimension);
        target.preferred = target.specified ?? measureGridSize(grid, children, dimension) + target.paddingStart + target.paddingEnd;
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

function alignedOffset(alignment: GridAlignment | FlexStyle["justifyContent"], space: number) {
    if (alignment === "center") return space / 2;
    if (alignment === "flex-end" || alignment === "end") return space;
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

function positionAligned(child: Item, dimension: Dimension, start: number, inner: number,
    alignment: GridAlignment | FlexAlignment) {
    const box = child[dimension];
    const available = inner - margins(box);
    const preferred = alignment === "stretch" && box.specified === undefined ? Math.max(0, available)
        : preferredSize(child, dimension, inner);
    const target = clamp(preferred, box);
    const offset = alignedOffset(alignment, available - target);
    positionAxis(child, dimension, target, start + box.marginStart + offset);
}

function positionCross(item: Item, children: readonly Item[], dimension: Dimension, inner: number) {
    const containerAlignment = item.source.style.alignItems ?? "stretch";
    for (const child of children) {
        const self = child.source.style.alignSelf;
        const alignment = self === undefined || self === "auto" ? containerAlignment : self;
        positionAligned(child, dimension, item[dimension].paddingStart, inner, alignment);
    }
}

interface GridCell {
    column: number;
    row: number;
    span: number;
}

interface Track {
    definition: GridTrack;
    base: number;
    start: number;
    size: number;
}

interface TrackAxis {
    tracks: Track[];
    gap: number;
    intrinsicUnit: number;
}

interface Grid {
    columns: TrackAxis;
    rows: TrackAxis;
    cells: GridCell[];
    spanning: number[];
}

const autoTrack: GridTrack = { kind: "auto" };

function makeTrack(definition: GridTrack): Track {
    const base = definition.kind === "fixed" ? definition.size
        : definition.kind === "fraction" ? definition.minimum ?? 0 : 0;
    return { definition, base, start: 0, size: 0 };
}

function trackAxis(template: readonly GridTrack[] | undefined, count: number, gap: number): TrackAxis {
    const tracks = template?.map(track => makeTrack(track)) ?? [];
    while (tracks.length < count) tracks.push(makeTrack(autoTrack));
    return { tracks, gap, intrinsicUnit: 0 };
}

function prepareGrid(style: LayoutStyle, children: readonly Item[]): Grid {
    let columns = Math.max(1, style.gridTemplateColumns?.length ?? 0);
    for (const child of children) columns = Math.max(columns, child.source.style.gridColumn ?? 1);

    const cells: GridCell[] = [];
    const spanning: number[] = [];
    let row = 0, column = 0;
    for (const child of children) {
        const span = child.source.style.gridColumn ?? 1;
        if (column + span > columns) {
            row++;
            column = 0;
        }
        if (span > 1) spanning.push(cells.length);
        cells.push({ column, row, span });
        column += span;
    }

    spanning.sort((a, b) => cells[a].span === cells[b].span ? a - b : cells[a].span - cells[b].span);
    return {
        columns: trackAxis(style.gridTemplateColumns, columns, style.columnGap ?? style.gap ?? 0),
        rows: trackAxis(style.gridTemplateRows, cells.length > 0 ? row + 1 : 0, style.rowGap ?? style.gap ?? 0),
        cells, spanning,
    };
}

function preferredContribution(item: Item, dimension: Dimension) {
    const box = item[dimension];
    return clamp(box.preferred, box) + margins(box);
}

function minimumContribution(item: Item, dimension: Dimension) {
    const box = item[dimension];
    const explicitMinimum = dimension === "width" ? item.source.style.minWidth : item.source.style.minHeight;
    if (explicitMinimum !== undefined) return box.minimum + margins(box);
    if (dimension === "width" && box.specified === undefined) {
        const minimum = item.source.minContentWidth?.();
        if (minimum !== undefined) return clamp(minimum + box.paddingStart + box.paddingEnd, box) + margins(box);
    }
    return preferredContribution(item, dimension);
}

function growIntrinsicSpan(axis: TrackAxis, child: Item, { column, span }: GridCell) {
    let size = (span - 1) * axis.gap;
    let autos = 0, factors = 0;
    for (let index = column; index < column + span; index++) {
        const { base, definition } = axis.tracks[index];
        size += base;
        if (definition.kind === "auto") autos++;
        else if (definition.kind === "fraction" && definition.minimum === undefined) factors += definition.factor;
    }
    if (autos === 0 && factors === 0) return;
    const needed = autos > 0 ? preferredContribution(child, "width") : minimumContribution(child, "width");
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
function fractionUnit(tracks: readonly Track[], start: number, count: number, available: number, divisorFloor: number): number {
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

function measureGridTracks(grid: Grid, children: readonly Item[], dimension: Dimension) {
    const axis = gridAxis(grid, dimension);
    for (let index = 0; index < children.length; index++) {
        const { column, row, span } = grid.cells[index];
        if (dimension === "width" && span > 1) continue;
        const track = axis.tracks[dimension === "width" ? column : row];
        if (track.definition.kind === "auto") {
            track.base = Math.max(track.base, preferredContribution(children[index], dimension));
        } else if (track.definition.kind === "fraction" && track.definition.minimum === undefined) {
            track.base = Math.max(track.base, minimumContribution(children[index], dimension));
        }
    }
    if (dimension === "width") {
        for (const index of grid.spanning) growIntrinsicSpan(axis, children[index], grid.cells[index]);
    }
}

function trackGaps(axis: TrackAxis) {
    return Math.max(0, axis.tracks.length - 1) * axis.gap;
}

function measureGridSize(grid: Grid, children: readonly Item[], dimension: Dimension) {
    const axis = gridAxis(grid, dimension);
    let unit = 0;
    for (let index = 0; index < children.length; index++) {
        const { column, row, span } = grid.cells[index];
        const start = dimension === "width" ? column : row;
        const count = dimension === "width" ? span : 1;
        const needed = preferredContribution(children[index], dimension) - (count - 1) * axis.gap;
        unit = Math.max(unit, fractionUnit(axis.tracks, start, count, needed, 0));
    }
    axis.intrinsicUnit = unit;
    let size = trackGaps(axis);
    for (const track of axis.tracks) size += trackSize(track, unit);
    return size;
}

function positionGrid(item: Item, grid: Grid, children: readonly Item[], dimension: Dimension, inner: number, definite: boolean) {
    const axis = gridAxis(grid, dimension);
    const unit = definite ? fractionUnit(axis.tracks, 0, axis.tracks.length, inner - trackGaps(axis), 1) : axis.intrinsicUnit;
    let cursor = item[dimension].paddingStart;
    for (const track of axis.tracks) {
        track.start = cursor;
        track.size = trackSize(track, unit);
        cursor += track.size + axis.gap;
    }

    const alignment = (dimension === "width" ? item.source.style.justifyItems : item.source.style.alignItems) ?? "stretch";
    for (let index = 0; index < children.length; index++) {
        const child = children[index];
        const { column, row, span } = grid.cells[index];
        const first = axis.tracks[dimension === "width" ? column : row];
        const last = dimension === "width" ? axis.tracks[column + span - 1] : first;
        const cellSize = last.start + last.size - first.start;
        positionAligned(child, dimension, first.start, cellSize, alignment);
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
    if (item.grid !== undefined) {
        const definite = assigned !== undefined || axis.specified !== undefined || size !== axis.preferred;
        positionGrid(item, item.grid, children, dimension, inner, definite);
    } else if (dimension === item.main) positionMain(item, children, dimension, inner);
    else positionCross(item, children, dimension, inner);
}

/** Calculate parent-local rectangles for a resolved, in-flow snapshot. */
export function solveLayout(this: void, root: FlexNode, assigned?: Partial<LayoutSize>): FlexLayout {
    const item = prepare(root);
    measureAxis(item, "width");
    positionAxis(item, "width", assigned?.width, 0);
    measureAxis(item, "height");
    positionAxis(item, "height", assigned?.height, 0);
    return item.result;
}

export const solveFlex = solveLayout;
