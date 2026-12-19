import type { Binding, ElementRef } from "../src/elements";
import type { ReadonlyRef } from "../src/reactivity";
import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import type { RuntimeScope } from "../src/runtime";
import { readCssColor } from "./css-color";
import { observeCssParent } from "./css-parent";
import type { Frame, Texture } from "./frames";
import { readLayoutParentSize, readLayoutValue } from "./layout-view";
import { api, isSecret, reveal, revealTable } from "./native";
import type {} from "./view";

/** A readable, numeric observation. Points are ordered by increasing x. */
export interface ChartPoint {
    readonly x: number;
    readonly y: number;
    /** Start a new series segment at this observation. */
    readonly gapBefore?: boolean;
}
/** A non-negative weight and a hex color for one clockwise sector. */
export interface PieSlice { readonly value: number; readonly color: string }

export interface ChartScale {
    readonly start: number;
    readonly span: number;
    readonly low: number;
    readonly high: number;
}

export interface ChartOptions {
    readonly points: Binding<readonly ChartPoint[]>;
    readonly scale?: ReadonlyRef<ChartScale | undefined>;
    readonly color?: string;
    readonly thickness?: number;
    readonly stepped?: boolean;
    readonly fill?: boolean;
}

interface Plot<T> {
    paint(this: void, data: OwnedReadonlyArray<T>, width: number, height: number): void;
    clear(this: void): void;
}

type Stroke = ReturnType<Frame["CreateLine"]>;
function unpixelated(region: Stroke | Texture) {
    region.SetSnapToPixelGrid?.(false);
    region.SetTexelSnappingBias?.(0);
}

function plotBounds(data: OwnedReadonlyArray<ChartPoint>, includeZero: boolean): ChartScale | undefined {
    if (revealTable(data) === undefined || data.length === 0) return;
    let low = 0, high = 0, previous: number | undefined;
    for (const point of data) {
        if (revealTable(point) === undefined || isSecret(point.x) || isSecret(point.y) || isSecret(point.gapBefore) ||
            !Number.isFinite(point.x) || !Number.isFinite(point.y) || (previous !== undefined && point.x < previous)) return;
        if (previous === undefined && !includeZero) { low = point.y; high = point.y; }
        else {
            low = Math.min(low, point.y);
            high = Math.max(high, point.y);
        }
        previous = point.x;
    }
    const start = data[0].x;
    return { low, high, start, span: data[data.length - 1].x - start };
}

/** Only readable series contribute. Empty series do not move the other layers. */
export function sharedChartBounds(series: readonly ReadonlyRef<readonly ChartPoint[]>[], includeZero: boolean, padding: number): ChartScale | undefined {
    let earliest = 0, latest = 0, low = 0, high = 0;
    let found = false;
    for (const source of series as OwnedReadonlyArray<ReadonlyRef<readonly ChartPoint[]>>) {
        const range = plotBounds(source.value as OwnedReadonlyArray<ChartPoint>, includeZero);
        if (!range) continue;
        const end = range.start + range.span;
        earliest = found ? Math.min(earliest, range.start) : range.start;
        latest = found ? Math.max(latest, end) : end;
        low = found ? Math.min(low, range.low) : range.low;
        high = found ? Math.max(high, range.high) : range.high;
        found = true;
    }
    if (!found) return;
    if (high === low) {
        // Keep a constant series centered even for fractional values near zero.
        const magnitude = Math.abs(high);
        const margin = magnitude === 0 ? 1 : Math.min(magnitude, Math.max(1, magnitude * 0.02));
        return { start: earliest, span: latest - earliest, low: low - margin, high: high + margin };
    }
    const margin = (high - low) * Math.max(0, Math.min(0.5, padding));
    return {
        start: earliest, span: latest - earliest,
        low: low > 0 ? Math.max(0, low - margin) : low === 0 && high > 0 ? 0 : low - margin,
        high: high < 0 ? Math.min(0, high + margin) : high === 0 && low < 0 ? 0 : high + margin,
    };
}

function layerBounds(data: OwnedReadonlyArray<ChartPoint>, scale?: ReadonlyRef<ChartScale | undefined>) {
    const own = plotBounds(data, scale === undefined);
    if (!own || !scale) return own;
    const range = scale.value;
    if (!range || own.low < range.low || own.high > range.high ||
        own.start < range.start || own.start + own.span > range.start + range.span) return;
    return range;
}

/** Fractions from the bottom left of the stroke's inner rectangle, for caller-owned overlays. */
export function chartPositions(input: readonly ChartPoint[], scale?: ReadonlyRef<ChartScale | undefined>) {
    const data = input as OwnedReadonlyArray<ChartPoint>;
    const output = ownedArray<{ readonly x: number; readonly y: number }>();
    const range = layerBounds(data, scale);
    if (!range) return output;
    const { low, high, start, span } = range;
    for (const point of data) {
        output.push({ x: span === 0 ? 0.5 : (point.x - start) / span, y: (point.y - low) / (high === low ? 1 : high - low) });
    }
    return output;
}

function linePlot(frame: Frame, options: ChartOptions): Plot<ChartPoint> {
    const lines = ownedArray<Stroke>();
    const areas = ownedArray<Texture>();
    const thickness = Math.max(1, options.thickness ?? 2);
    const [r, g, b, a] = readCssColor(options.color ?? "#ffffff") ?? [1, 1, 1, 1];
    const bottom = options.fill ? api.CreateColor?.(r, g, b, a * 0.02) : undefined;
    const top = options.fill ? api.CreateColor?.(r, g, b, a * 0.32) : undefined;
    let used = 0;
    let filled = 0;

    function stroke(x1: number, y1: number, x2: number, y2: number) {
        if (options.fill || (x1 === x2 && y1 === y2)) return;
        let line = lines[used++];
        if (line === undefined) {
            line = frame.CreateLine(undefined, "OVERLAY");
            unpixelated(line);
            line.SetColorTexture(r, g, b, a);
            line.SetThickness(thickness);
            lines.push(line);
        }
        line.SetStartPoint("BOTTOMLEFT", frame, x1, y1);
        line.SetEndPoint("BOTTOMLEFT", frame, x2, y2);
        line.Show();
    }
    function fill(x: number, width: number, left: number, right: number) {
        const height = Math.max(left, right);
        if (width <= 0 || height <= 0) return;
        let region = areas[filled++];
        if (region === undefined) {
            region = frame.CreateTexture(undefined, "ARTWORK");
            unpixelated(region);
            if (top !== undefined && bottom !== undefined && region.SetGradient !== undefined) {
                region.SetColorTexture(1, 1, 1, 1);
                region.SetGradient("VERTICAL", bottom, top);
            } else region.SetColorTexture(r, g, b, a * 0.16);
            areas.push(region);
        }
        region.ClearAllPoints();
        region.SetPoint("BOTTOMLEFT", frame, "BOTTOMLEFT", x, 0);
        region.SetSize(width, height);
        region.SetVertexOffset(1, 0, left - height);
        region.SetVertexOffset(3, 0, right - height);
        region.Show();
    }
    function trim() {
        for (let i = used; i < lines.length; i++) lines[i].Hide();
        for (let i = filled; i < areas.length; i++) areas[i].Hide();
    }
    function clear(this: void) {
        used = 0;
        filled = 0;
        trim();
    }
    function paint(this: void, data: OwnedReadonlyArray<ChartPoint>, width: number, height: number) {
        if (data.length === 0 || width <= thickness || height <= thickness) return clear();
        const range = layerBounds(data, options.scale);
        if (!range) return clear();
        const { low, high, start, span } = range;
        const inset = thickness / 2;
        const scale = (height - thickness) / (high === low ? 1 : high - low);
        used = 0;
        filled = 0;
        let x = inset, y = inset + (data[0].y - low) * scale;
        if (span === 0) {
            y = inset + (data[data.length - 1].y - low) * scale;
            stroke(x, y, width - inset, y);
            if (options.fill) fill(x, width - thickness, y, y);
        } else {
            x += (width - thickness) * (data[0].x - start) / span;
            for (let i = 1; i < data.length; i++) {
                const point = data[i];
                const nextX = inset + (width - thickness) * (point.x - start) / span;
                const nextY = inset + (point.y - low) * scale;
                if (point.gapBefore) {
                    x = nextX;
                    y = nextY;
                    continue;
                }
                const endY = options.stepped ? y : nextY;
                if (options.fill) fill(x, nextX - x, y, endY);
                stroke(x, y, nextX, endY);
                if (options.stepped) stroke(nextX, y, nextX, nextY);
                x = nextX;
                y = nextY;
            }
        }
        trim();
    }
    return { paint, clear };
}

const turn = Math.PI * 2;
function piePlot(frame: Frame): Plot<PieSlice> {
    const pieces = ownedArray<Texture>();
    let used = 0;
    function trim() {
        for (let i = used; i < pieces.length; i++) pieces[i].Hide();
    }
    function clear(this: void) {
        used = 0;
        trim();
    }
    function paint(this: void, data: OwnedReadonlyArray<PieSlice>, width: number, height: number) {
        const radius = Math.min(width, height) / 2;
        let total = 0;
        for (const item of data) {
            if (revealTable(item) === undefined || isSecret(item.value) || !Number.isFinite(item.value)) return clear();
            if (item.value > 0) total += item.value;
        }
        if (radius <= 0 || total <= 0) return clear();
        used = 0;
        let angle = 0;
        for (const item of data) {
            if (item.value <= 0) continue;
            const color = readCssColor(item.color);
            if (color === undefined) return clear();
            const count = Math.ceil(32 * item.value / total);
            const step = turn * item.value / total / count;
            for (let i = 0; i < count; i++) {
                let piece = pieces[used++];
                if (piece === undefined) {
                    piece = frame.CreateTexture(undefined, "ARTWORK");
                    piece.SetPoint("CENTER", frame, "CENTER", 0, 0);
                    unpixelated(piece);
                    pieces.push(piece);
                }
                // A quad is two consecutive triangles. The lower-left vertex is the hub.
                // The other three vertices follow the circumference clockwise from 12 o'clock.
                const middle = angle + step / 2;
                const end = angle + step;
                piece.SetSize(radius * 2, radius * 2);
                piece.SetColorTexture(color[0], color[1], color[2], color[3]);
                piece.SetVertexOffset(1, radius * (Math.sin(angle) + 1), radius * (Math.cos(angle) - 1));
                piece.SetVertexOffset(2, radius, radius);
                piece.SetVertexOffset(3, radius * (Math.sin(middle) - 1), radius * (Math.cos(middle) - 1));
                piece.SetVertexOffset(4, radius * (Math.sin(end) - 1), radius * (Math.cos(end) + 1));
                piece.Show();
                angle = end;
            }
        }
        trim();
    }
    return { paint, clear };
}

// The native regions and the size subscription have exactly the host frame's lifetime.
function plotRef<T extends object>(input: Binding<readonly T[]>, build: (this: void, frame: Frame) => Plot<T>): ElementRef<"frame"> {
    const owner = currentScope();
    let mount: RuntimeScope | undefined;
    return frame => {
        mount?.dispose();
        mount = undefined;
        if (frame === undefined || owner === undefined || !owner.isActive()) return;
        const scope = owner.fork();
        mount = scope;
        const measured = observeCssParent(frame, scope);
        if (!measured.ok) { owner.report(measured); return; }
        const size = measured.value;
        if (size === undefined) return;
        const pending = (size.width.value ?? 0) <= 0 || (size.height.value ?? 0) <= 0;
        const parent = pending ? reveal(frame.GetParent?.()) as Frame | undefined : undefined;
        const observed = parent === undefined ? undefined : observeCssParent(parent, scope);
        const container = observed?.ok ? observed.value : undefined;
        const plot = build(frame);
        scope.report(scope.onDispose(plot.clear));
        const start = () => {
            scope.report(scope.watchEffect(() => {
                const width = size.width.value ?? 0;
                const height = size.height.value ?? 0;
                const result = readLayoutValue(input);
                if (!result.ok) { plot.clear(); return result; }
                const values = revealTable(result.value) as OwnedReadonlyArray<T> | undefined;
                if (values === undefined || values.length === 0) return plot.clear();
                if (width > 0 && height > 0) return plot.paint(values, width, height);
                // The two anchors of an inset layer may settle after mount. A resize of
                // the container is also a reason to remeasure, never a substitute for its size.
                if (container !== undefined && ((container.width.value ?? 0) <= 0 || (container.height.value ?? 0) <= 0)) return plot.clear();
                const current = readLayoutParentSize(frame);
                plot.paint(values, current?.width ?? 0, current?.height ?? 0);
            }, "Chart"));
        };
        if (pending) scope.nextTick(start, "Chart / initial layout");
        else start();
    };
}

export function lineChartRef(options: ChartOptions) {
    return plotRef(options.points, frame => linePlot(frame, options));
}
export function pieChartRef(slices: Binding<readonly PieSlice[]>) {
    return plotRef(slices, piePlot);
}
