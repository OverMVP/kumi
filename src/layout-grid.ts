import type { GridTrack } from "./grid-tracks";
import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "./owned-collections";
import { clamp, margins, axisGap } from "./layout-geometry";
import { type LayoutStyle, type Item, type Dimension } from "./flex-layout";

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

export interface Grid {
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

export function repeatColumns(track: Extract<GridTrack, { kind: "fraction" }>, width: number, gap: number, items: number) {
    const capacity = Math.floor((width + gap) / (track.minimum! + gap));
    return Math.max(1, Math.min(1024, capacity, track.repeat === "auto-fit" ? items : 1024));
}

export function prepareGrid(style: LayoutStyle, children: OwnedReadonlyArray<Item>, previous?: Grid, width?: number): Grid {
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

export function minContentBox(item: Item): number {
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
export function fractionUnit(tracks: OwnedReadonlyArray<Track>, start: number, count: number, available: number, divisorFloor: number): number {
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

export function trackSize(track: Track, unit: number) {
    const { definition, base } = track;
    if (definition.kind !== "fraction" || definition.factor === 0) return base;
    return Math.max(base, unit * definition.factor);
}

export function gridAxis(grid: Grid, dimension: Dimension) {
    return dimension === "width" ? grid.columns : grid.rows;
}

export function measureGridTracks(grid: Grid, children: OwnedReadonlyArray<Item>, dimension: Dimension) {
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

export function trackGaps(axis: TrackAxis) {
    return Math.max(0, axis.tracks.length - 1) * axis.gap;
}

export function measureGridSize(grid: Grid, children: OwnedReadonlyArray<Item>, dimension: Dimension) {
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

export type { GridCell };
