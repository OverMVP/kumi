import { createElement, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";

type Frame = NativeIntrinsicElements["div"];
type Button = NativeIntrinsicElements["button"];

export interface ToolbarMeasure {
    readonly length: number;
    readonly itemSize: number;
    readonly count: number;
    readonly groups: number;
    readonly gap: number;
    readonly groupGap: number;
    /** Total leading and trailing space inside each group. */
    readonly groupPadding: number;
    /** Extra space needed for optional labels on the primary axis. */
    readonly labels: number;
}

/** Drop labels before shrinking square hit targets. Call when the layout changes. */
export function measureToolbar(this: void, input: ToolbarMeasure) {
    const groups = Math.min(input.groups, input.count);
    const fixed = Math.max(0, groups - 1) * input.groupGap + groups * input.groupPadding
        + (input.count - groups) * input.gap;
    const available = input.length - fixed;
    const compact = input.count * input.itemSize + input.labels > available;
    const size = input.count === 0 ? input.itemSize
        : Math.max(1, Math.min(input.itemSize, Math.floor(available / input.count)));
    const length = fixed + input.count * size + (compact || input.count === 0 ? 0 : input.labels);
    return { compact, size, length };
}

interface Axis {
    readonly vertical: boolean;
    readonly length: NonNullable<Frame["width"]>;
    readonly thickness: NonNullable<Frame["height"]>;
}
type RegionProps = Omit<Frame, "width" | "height"> & Axis;
type ItemProps = Omit<Button, "width" | "height" | "unstyled"> & Axis;

function Region(this: void, input: RegionProps) {
    const { vertical, length, thickness, ...rest } = input as OwnedRecord<RegionProps>;
    const props: Frame = rest;
    props.width = vertical ? thickness : length;
    props.height = vertical ? length : thickness;
    return createElement("div", props);
}
function Item(this: void, input: ItemProps) {
    const { vertical, length, thickness, ...rest } = input as OwnedRecord<ItemProps>;
    const props: Button = rest;
    props.width = vertical ? thickness : length;
    props.height = vertical ? length : thickness;
    props.unstyled = true;
    return createElement("button", props);
}

/** Axis-aware containers and an unstyled trigger. The caller supplies flow and artwork. */
export const Toolbar = { Root: Region, Group: Region, Item };
