import { createElement, type Element, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord, OwnedReadonlyArray } from "../src/owned-collections";
import { derived, type ReadonlyRef } from "../src/reactivity";
import { chartPositions, lineChartRef, pieChartRef, sharedChartBounds, type ChartPoint, type ChartScale, type PieSlice } from "../wow/charts";

export type { ChartPoint, ChartScale, PieSlice } from "../wow/charts";

type Surface = NativeIntrinsicElements["div"];
type Plot = Pick<NativeIntrinsicElements["frame"], "className" | "style" | "width" | "height" | "shown" | "opacity" | "cssVars">;

/** Align the axes of overlaid series, including layers that cover only part of the interval. */
export function useChartScale(series: readonly ReadonlyRef<readonly ChartPoint[]>[], options?: { readonly includeZero?: boolean; readonly padding?: number }) {
    return derived(() => sharedChartBounds(series, options?.includeZero ?? false, options?.padding ?? 0.08));
}
export function useChart(points: ReadonlyRef<readonly ChartPoint[]>, options?: {
    readonly stepped?: boolean;
    readonly thickness?: number;
    readonly scale?: ReadonlyRef<ChartScale | undefined>;
}) {
    return {
        points, stepped: options?.stepped, thickness: options?.thickness, scale: options?.scale,
        positions: derived(() => chartPositions(points.value, options?.scale)),
        empty: derived(() => (points.value as OwnedReadonlyArray<ChartPoint>).length === 0),
    };
}
export function usePieChart(slices: ReadonlyRef<readonly PieSlice[]>) {
    return { slices, empty: derived(() => !(slices.value as OwnedReadonlyArray<PieSlice>).some(slice => slice.value > 0)) };
}

export type ChartLayerProps = Plot & { readonly state: ReturnType<typeof useChart>; readonly color?: string };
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
function Point(input: Omit<Surface, "shown" | "cssVars"> & { readonly state: ReturnType<typeof useChart>; readonly index: number }) {
    const { state, index, ...rest } = input as OwnedRecord<typeof input>;
    const position = () => state.positions.value[index];
    const props: Surface = rest;
    props.shown = derived(() => position() !== undefined);
    props.cssVars = {
        "--chart-x": derived(() => String((position()?.x ?? 0) * 100) + "%"),
        "--chart-y": derived(() => String((1 - (position()?.y ?? 0)) * 100) + "%"),
    };
    return createElement("div", props);
}
function layer(input: ChartLayerProps, fill: boolean): Element<"frame"> {
    const { state, color, ...rest } = input as OwnedRecord<ChartLayerProps>;
    const props: NativeIntrinsicElements["frame"] = rest;
    props.ref = lineChartRef({ points: state.points, scale: state.scale, stepped: state.stepped, thickness: state.thickness, color, fill });
    return createElement("frame", props) as Element<"frame">;
}
function Line(input: ChartLayerProps) {
    return layer(input, false);
}
function Area(input: ChartLayerProps) {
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
