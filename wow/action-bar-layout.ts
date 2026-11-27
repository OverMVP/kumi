import type { Anchor } from "../src/elements";
import type { ReadonlyRef } from "../src/reactivity";
import { computed, computedResult } from "../src/reactive-scope";
import { ok } from "../src/result";
import { snapPixel } from "./pixel";

export interface ActionBarPosition {
    readonly x: number;
    readonly y: number;
}

export interface ActionBarLayoutOptions {
    readonly count: ReadonlyRef<number>;
    readonly slotSize: ReadonlyRef<number>;
    readonly vertical: ReadonlyRef<boolean>;
    readonly pixel: ReadonlyRef<number>;
    readonly x: ReadonlyRef<number>;
    readonly y: ReadonlyRef<number>;
    readonly preview: ReadonlyRef<ActionBarPosition | undefined>;
    readonly gap: number;
    readonly padding: number;
    readonly controlSize: number;
    readonly controlGap: number;
    readonly iconInsetPixels: number;
}

function measure(size: number, pixel: number, options: ActionBarLayoutOptions) {
    const cell = snapPixel(size, pixel);
    const step = cell + snapPixel(options.gap, pixel);
    const control = snapPixel(options.controlSize, pixel);
    const padding = snapPixel(options.padding, pixel);
    const trayInset = control + snapPixel(options.controlGap, pixel);
    const first = trayInset + padding;
    const across = Math.max(cell, control) + 2 * padding;
    return {
        cell, step, first, control, trayInset, across,
        cellCenter: snapPixel((across - cell) / 2, pixel),
        controlCenter: snapPixel((across - control) / 2, pixel),
    };
}

/** Bind an explicitly anchored strip of secure slots, a tray and two end controls. */
export function useActionBarLayout(this: void, options: ActionBarLayoutOptions) {
    const { count, slotSize, vertical, pixel, preview, x, y } = options;
    const geometry = computed(() => measure(slotSize.value, pixel.value, options));

    function select<Value>(read: (this: void, value: ReturnType<typeof measure>) => Value) {
        return computedResult(() => {
            const size = geometry.value;
            return size.ok ? ok(read(size.value)) : size;
        });
    }

    function length(value: ReturnType<typeof measure>) {
        const slots = count.value;
        return 2 * value.first + (slots > 0 ? value.cell + (slots - 1) * value.step : 0);
    }

    const anchor = computed<Anchor>(() => {
        const current = preview.value;
        return { point: "BOTTOM", x: snapPixel(current?.x ?? x.value, pixel.value), y: snapPixel(current?.y ?? y.value, pixel.value) };
    });
    const control = select(value => value.control);
    const cell = select(value => value.cell);
    const icon = select(value => value.cell - 2 * options.iconInsetPixels * pixel.value);

    return {
        bar: {
            anchor,
            width: select(value => vertical.value ? value.across : length(value)),
            height: select(value => vertical.value ? length(value) : value.across),
        },
        start: {
            width: control, height: control,
            anchor: select((value): Anchor => vertical.value
                ? { point: "TOPLEFT", x: value.controlCenter }
                : { point: "TOPLEFT", y: -value.controlCenter }),
        },
        end: {
            width: control, height: control,
            anchor: select((value): Anchor => vertical.value
                ? { point: "BOTTOMLEFT", x: value.controlCenter }
                : { point: "TOPRIGHT", y: -value.controlCenter }),
        },
        tray: {
            width: select(value => vertical.value ? value.across : length(value) - 2 * value.trayInset),
            height: select(value => vertical.value ? length(value) - 2 * value.trayInset : value.across),
            anchor: select((value): Anchor => vertical.value
                ? { point: "TOPLEFT", y: -value.trayInset }
                : { point: "TOPLEFT", x: value.trayInset }),
        },
        iconSize: icon,
        cellSize: cell,
        slot(this: void, index: number) {
            return {
                width: cell,
                height: cell,
                shown: computed(() => index < count.value),
                anchor: select((value): Anchor => {
                    const offset = value.first + index * value.step;
                    return vertical.value
                        ? { point: "TOPLEFT", x: value.cellCenter, y: -offset }
                        : { point: "TOPLEFT", x: offset, y: -value.cellCenter };
                }),
            };
        },
    };
}
