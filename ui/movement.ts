import { createElement, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import { shallowRef } from "../src/reactivity";

export interface DragOptions<T, K> {
    /** Deltas are relative to the press in local pixels. Returning undefined invalidates the gesture. */
    project(this: void, key: K, x: number, y: number, previous: T | undefined): T | undefined;
    commit(this: void, key: K, value: T): void;
}
export interface MoveBinding {
    move(this: void, x: number, y: number): void;
    drop(this: void, x: number, y: number): void;
    cancel(this: void): void;
}
export function useDragDrop<T, K extends string | number>(options: DragOptions<T, K>) {
    const owner = currentScope();
    const draft = shallowRef<T | undefined>(undefined);
    let source: K | undefined;
    let interrupted = false;
    function cancel(this: void) {
        interrupted = false;
        source = undefined;
        draft.value = undefined;
    }
    function interrupt(this: void) {
        if (source === undefined) return;
        interrupted = true;
        draft.value = undefined;
    }
    function move(this: void, key: K, x: number, y: number) {
        if (interrupted || owner?.isActive() === false) return;
        if (source === undefined) source = key;
        if (source !== key) return;
        const next = options.project(key, x, y, draft.value);
        if (next === undefined) interrupt();
        else draft.value = next;
    }
    function drop(this: void, key: K, x: number, y: number) {
        if (source !== key) return;
        const next = interrupted || owner?.isActive() === false ? undefined : options.project(key, x, y, draft.value);
        cancel();
        if (next !== undefined) options.commit(key, next);
    }
    function handle(this: void, key: K): MoveBinding {
        return {
            move: (x, y) => move(key, x, y),
            drop: (x, y) => drop(key, x, y),
            cancel: () => {
                if (source === key) cancel();
            },
        };
    }
    if (owner) owner.report(owner.onDispose(cancel));
    return { draft, handle, move, drop, cancel, interrupt };
}
export interface MoveOptions<T> {
    project(this: void, x: number, y: number, previous: T | undefined): T | undefined;
    commit(this: void, value: T): void;
}
export function useMove<T>(options: MoveOptions<T>) {
    const drag = useDragDrop<T, number>({
        project: (_, x, y, previous) => options.project(x, y, previous),
        commit: (_, value) => options.commit(value),
    });
    const handle = drag.handle(0);
    return { draft: drag.draft, interrupt: drag.interrupt, move: handle.move, drop: handle.drop, cancel: drag.cancel };
}
export type SizeRange = readonly [min: number, max: number];
export function constrainDimension(value: number, range: SizeRange) {
    return Math.max(range[0], Math.min(range[1], Math.round(value)));
}
export interface ResizeOptions {
    width(this: void): number;
    height(this: void): number;
    readonly horizontal?: SizeRange;
    readonly vertical?: SizeRange;
    disabled?(this: void): boolean;
    commit(this: void, width: number, height: number): void;
}
/** Bottom right grip. Omit a range to lock the corresponding axis. */
export function useResize(options: ResizeOptions) {
    return useMove<{ width: number; height: number; originWidth: number; originHeight: number }>({
        project: (x, y, previous) => {
            if (options.disabled?.()) return;
            const originWidth = previous?.originWidth ?? options.width();
            const originHeight = previous?.originHeight ?? options.height();
            const width = options.horizontal ? constrainDimension(originWidth + x, options.horizontal) : originWidth;
            const height = options.vertical ? constrainDimension(originHeight - y, options.vertical) : originHeight;
            return previous?.width === width && previous.height === height
                ? previous
                : { width, height, originWidth, originHeight };
        },
        commit: (size) => options.commit(size.width, size.height),
    });
}
type Button = NativeIntrinsicElements["button"];
function Handle(input: Omit<Button, "onMove" | "onMoveCancel" | "onMoveEnd" | "unstyled"> & { binding: MoveBinding }) {
    const { binding, ...rest } = input as OwnedRecord<typeof input>;
    const props: Button = rest;
    props.unstyled = true;
    props.onMove = binding.move;
    props.onMoveEnd = binding.drop;
    props.onMoveCancel = binding.cancel;
    return createElement("button", props);
}
export const Draggable = { Handle };
export const Resizable = { Handle };
