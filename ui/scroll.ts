import { createElement, type NativeIntrinsicElements } from "../src/elements";
import { ownedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { watch, currentScope } from "../src/reactive-scope";
import { derived, ref } from "../src/reactivity";
import { attachRowWheel } from "../wow/scroll-controls";

type FrameProps = NativeIntrinsicElements["div"];
function Frame(props: FrameProps) {
    return createElement("div", props);
}
function Viewport(props: NativeIntrinsicElements["scrollview"]) {
    return createElement("scrollview", props);
}

export interface VirtualListOptions<T> {
    items(this: void): readonly T[];
    /** Suspend the source while the viewport is closed. Retain the physical slot identities. */
    enabled?(this: void): boolean;
    readonly rowHeight: number;
    readonly visibleRows: number;
    readonly overscan?: number;
}
/** Fixed-height rows with stable physical slots. Keep key={slot} on the outer row. */
export function useVirtualList<T>(options: VirtualListOptions<T>) {
    const rowHeight = Math.max(1, options.rowHeight);
    const overscan = Math.max(0, Math.floor(options.overscan ?? 1));
    const capacity = Math.max(1, Math.floor(options.visibleRows)) + 2 * overscan;
    const slots = ref(ownedArray<number>());
    const row = ref(0);
    const length = () => options.enabled?.() === false ? 0 : (options.items() as OwnedReadonlyArray<T>).length;
    const first = derived(() => Math.max(0, Math.min(row.value - overscan, length() - capacity)));
    const height = derived(() => length() * rowHeight);
    const spacer = derived(() => first.value * rowHeight);
    watch(
        length,
        (count) => {
            const needed = Math.min(count, capacity);
            if (needed <= slots.value.length) return;
            const next = ownedArray<number>();
            for (let i = 0; i < needed; i++) next.push(i);
            slots.value = next;
        },
        { immediate: true },
    );
    function onScroll(this: void, offset: number) {
        row.value = Math.max(0, Math.floor(offset / rowHeight));
    }
    function at(this: void, index: number): T | undefined {
        if (options.enabled?.() === false) return undefined;
        return (options.items() as OwnedReadonlyArray<T>)[first.value + index];
    }
    return { slots, first, height, spacer, onScroll, at };
}

/** Recycle only the rows leaving the viewport. Anchor each slot at top(slot). */
export function useRollingRows<T>(options: VirtualListOptions<T>) {
    const list = useVirtualList(options);
    function relative(slot: number) {
        const capacity = list.slots.value.length;
        return capacity === 0 ? 0 : (slot + capacity - (list.first.value % capacity)) % capacity;
    }
    function top(this: void, slot: number) {
        return list.spacer.value + relative(slot) * Math.max(1, options.rowHeight);
    }
    function at(this: void, slot: number) {
        return list.at(relative(slot));
    }
    return { slots: list.slots, height: list.height, onScroll: list.onScroll, top, at };
}

export interface CarouselOptions<T> {
    items(this: void): readonly T[];
    selected(this: void): string;
    key(this: void, item: T): string;
    readonly visible: number;
    onChange(this: void, key: string): void;
}
export function useCarousel<T>(options: CarouselOptions<T>) {
    const scope = currentScope();
    const start = ref(0);
    const size = Math.max(1, Math.floor(options.visible));
    const positions = ownedArray<number>();
    for (let i = 0; i < size; i++) positions.push(i);
    const limit = () => Math.max(0, (options.items() as OwnedReadonlyArray<T>).length - size);
    function move(this: void, steps: number) {
        start.value = Math.max(0, Math.min(limit(), start.value + Math.round(steps)));
    }
    function revealSelection(this: void) {
        const selected = options.selected();
        const items = options.items() as OwnedReadonlyArray<T>;
        let index = 0;
        while (index < items.length && options.key(items[index]!) !== selected) index++;
        start.value = index === items.length ? 0 : Math.max(0, Math.min(limit(), index - Math.floor(size / 2)));
    }
    watch(options.selected, revealSelection, { immediate: true });
    watch(options.items, revealSelection);
    function at(this: void, index: number): T | undefined {
        return (options.items() as OwnedReadonlyArray<T>)[start.value + index];
    }
    function select(this: void, index: number) {
        const item = at(index);
        if (item !== undefined) options.onChange(options.key(item));
    }
    let release: (() => void) | undefined;
    const bind: NonNullable<FrameProps["ref"]> = (frame) => {
        release?.();
        release =
            frame === undefined || scope === undefined
                ? undefined
                : attachRowWheel(frame, scope, () => limit() > 0, move);
    };
    return { positions, start, limit, move, at, select, bind, revealSelection };
}
type StepProps = Omit<NativeIntrinsicElements["button"], "onClick" | "disabled"> & {
    readonly by: number;
    readonly carousel: Pick<ReturnType<typeof useCarousel>, "start" | "limit" | "move">;
};
function Step(input: StepProps) {
    const { carousel, by, ...rest } = input as OwnedRecord<StepProps>;
    const props: NativeIntrinsicElements["button"] = rest;
    props.unstyled = true;
    props.disabled = derived(() => (by < 0 ? carousel.start.value === 0 : carousel.start.value >= carousel.limit()));
    props.onClick = () => carousel.move(by);
    return createElement("button", props);
}
export const ScrollArea = { Root: Frame, Viewport, Content: Frame };
export const VirtualList = { Viewport, Content: Frame, Spacer: Frame };
export const Carousel = { Root: Frame, Step };
