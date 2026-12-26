import { computedSnapshot } from "../src/reactivity";
import { createElement, type Element, type NativeIntrinsicElements } from "../src/elements";
import { ownedArray, type OwnedRecord, type OwnedReadonlyArray } from "../src/owned-collections";
import { derived, type ReadonlyRef } from "../src/reactivity";
import { currentScope } from "../src/reactive-scope";
import { chartPositions, layerBounds, lineChartRef, pieChartRef, sharedChartBounds, type ChartPoint, type ChartScale, type PieSlice } from "../wow/charts";

export type { ChartPoint, ChartScale, PieSlice } from "../wow/charts";

type Surface = NativeIntrinsicElements["div"];
const noPositions = ownedArray<{ readonly x: number; readonly y: number }>();
type Plot = Pick<NativeIntrinsicElements["frame"], "className" | "style" | "width" | "height" | "shown" | "opacity" | "cssVars">;

// Axis labels, markers and layers read the same geometry. Cache lazily so a line-only
// plot never builds a marker array. Standalone reads outside a mount still work.
function cached<T>(read: (this: void) => T, fallback: T): ReadonlyRef<T> {
    const source = currentScope()?.computed(read);
    if (!source) return derived(read);
    return derived(() => {
        const result = computedSnapshot(source);
        return result.ok ? result.value : fallback;
    });
}

/** Align the axes of overlaid series, including layers that cover only part of the interval. */
export function useChartScale(series: readonly ReadonlyRef<readonly ChartPoint[]>[], options?: { readonly includeZero?: boolean; readonly padding?: number }) {
    return cached(() => sharedChartBounds(series, options?.includeZero ?? false, options?.padding ?? 0.08), undefined);
}
export function useChart(points: ReadonlyRef<readonly ChartPoint[]>, options?: {
    readonly stepped?: boolean;
    /** A shape-preserving cubic through the original samples. Stepped series retain exact jumps. */
    readonly smooth?: boolean;
    readonly thickness?: number;
    readonly scale?: ReadonlyRef<ChartScale | undefined>;
}) {
    const bounds = cached(() => layerBounds(points.value as OwnedReadonlyArray<ChartPoint>, options?.scale), undefined);
    return {
        bounds, points, stepped: options?.stepped, smooth: options?.smooth, thickness: options?.thickness, scale: options?.scale,
        positions: cached(() => chartPositions(points.value, bounds.value), noPositions),
        empty: derived(() => (points.value as OwnedReadonlyArray<ChartPoint>).length === 0),
    };
}
export function usePieChart(slices: ReadonlyRef<readonly PieSlice[]>) {
    return { slices, empty: derived(() => !(slices.value as OwnedReadonlyArray<PieSlice>).some(slice => slice.value > 0)) };
}

export type ChartLayerProps = Plot & { readonly state: ReturnType<typeof useChart>; readonly color?: string | ReadonlyRef<string> };
export type PieSectorsProps = Plot & { readonly state: ReturnType<typeof usePieChart> };

function Root(props: Surface) {
    return createElement("div", props);
}
function Empty(input: Omit<Surface, "shown"> & { readonly state: { readonly empty: ReadonlyRef<boolean> } }) {
    const { state, ...rest } = input as OwnedRecord<typeof input>;
    const props: Surface = rest;
    props.shown = state.empty;
    return createElement("div", props);
}
/** Project one zero-based sample into CSS coordinates. The caller owns the marker and hit target. */
function Point(input: Omit<Surface, "shown" | "cssVars"> & { readonly state: ReturnType<typeof useChart>; readonly index: number | "last" }) {
    const { state, index, ...rest } = input as OwnedRecord<typeof input>;
    // Project this sample directly. A moving endpoint does not need positions for every observation.
    const sample = () => {
        const data = state.points.value as OwnedReadonlyArray<ChartPoint>;
        return data[index === "last" ? data.length - 1 : index];
    };
    const props: Surface = rest;
    props.shown = derived(() => state.bounds.value !== undefined && sample() !== undefined);
    props.cssVars = {
        "--chart-x": derived(() => {
            const range = state.bounds.value;
            const point = range && sample();
            if (!point || !range) return "0%";
            return range.span === 0 ? "50%" : String((point.x - range.start) / range.span * 100) + "%";
        }),
        "--chart-y": derived(() => {
            const range = state.bounds.value;
            const point = range && sample();
            if (!point || !range) return "100%";
            const height = range.high - range.low;
            return String((1 - (point.y - range.low) / (height === 0 ? 1 : height)) * 100) + "%";
        }),
    };
    return createElement("div", props);
}
type LineProps = ChartLayerProps & {
    /** Optional white stroke mask stretched along each segment. Transparent edges soften diagonal lines. */
    readonly strokeTexture?: string;
};
type AreaProps = ChartLayerProps & { readonly gradient?: boolean };
function layer(input: LineProps & AreaProps, fill: boolean): Element<"frame"> {
    const { state, color, strokeTexture, gradient, ...rest } = input as OwnedRecord<LineProps & AreaProps>;
    const props: NativeIntrinsicElements["frame"] = rest;
    props.ref = lineChartRef({ points: state.points, scale: state.scale, stepped: state.stepped, smooth: state.smooth, thickness: state.thickness, color, strokeTexture, gradient, fill }, state.bounds);
    return createElement("frame", props) as Element<"frame">;
}
function Line(input: LineProps) {
    return layer(input, false);
}
function Area(input: AreaProps) {
    return layer(input, true);
}
function Sectors(input: PieSectorsProps): Element<"frame"> {
    const { state, ...rest } = input as OwnedRecord<PieSectorsProps>;
    const props: NativeIntrinsicElements["frame"] = rest;
    props.ref = pieChartRef(state.slices);
    return createElement("frame", props) as Element<"frame">;
}

/** Compose independently styled layers. Place Area before Line for a filled graph. */
export const Chart = { Root, Line, Area, Point, Empty };
/** Clockwise sectors from 12 o'clock. Legends, overlays and empty content belong to the caller. */
export const PieChart = { Root, Sectors, Empty };
