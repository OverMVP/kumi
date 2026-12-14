import { createElement, type Element, type NativeIntrinsicElements } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { watch } from "../src/reactive-scope";
import { derived, ref, type ReadonlyRef } from "../src/reactivity";

type Button = NativeIntrinsicElements["button"];
type Range = Extract<NativeIntrinsicElements["input"], { type: "range" }>;
export type SliderProps = Omit<Range, "type" | "value" | "onChange"> & {
    readonly value: ReadonlyRef<number>;
    /** Otherwise publish the value on release, and cancel a draft when hidden. */
    readonly live?: boolean;
    onChange(this: void, value: number): void;
    onDraftChange?(this: void, value?: number): void;
};

function RangeRoot(input: SliderProps) {
    const { live, value, onChange, onDraftChange, onCommit, onCancel, ...rest } = input as OwnedRecord<SliderProps>;
    const props: Partial<Range> = rest;
    props.type = "range";
    if (live) {
        props.value = value;
        props.onChange = onChange;
        props.onCommit = onCommit;
        props.onCancel = onCancel;
    } else {
        const draft = ref<number | undefined>(undefined);
        function clear(this: void) {
            if (draft.value === undefined) return;
            draft.value = undefined;
            onDraftChange?.();
        }
        props.value = derived(() => draft.value ?? value.value);
        props.onChange = (next) => {
            draft.value = next;
            onDraftChange?.(next);
        };
        props.onCancel = () => {
            clear();
            onCancel?.();
        };
        props.onCommit = () => {
            const next = draft.value;
            if (next === undefined) return;
            if (next !== value.value) onChange(next);
            clear();
            onCommit?.();
        };
        watch(() => value.value, clear);
    }
    return createElement("input", props as Range) as Element<"range">;
}

export interface CheckedOptions {
    readonly checked: ReadonlyRef<boolean>;
    onChange(this: void, value: boolean): void;
    onBlur?(this: void): void;
}
export function useCheckbox(options: CheckedOptions) {
    function toggle(this: void) {
        options.onChange(!options.checked.value);
        options.onBlur?.();
    }
    return { checked: options.checked, toggle };
}
export type CheckRootProps = Omit<Button, "checked" | "onClick" | "unstyled"> & CheckedOptions;
function CheckRoot(input: CheckRootProps) {
    const { onChange, onBlur, ...rest } = input as OwnedRecord<CheckRootProps>;
    const props: Button = rest;
    props.unstyled = true;
    props.onClick = useCheckbox(input).toggle;
    return createElement("button", props);
}
type Image = NativeIntrinsicElements["image"];
function Indicator(input: Omit<Image, "shown"> & { checked: ReadonlyRef<boolean> }) {
    const { checked, ...rest } = input as OwnedRecord<typeof input>;
    const props: Image = rest;
    props.shown = checked;
    return createElement("image", props);
}
export function useRadioGroup<T>(value: ReadonlyRef<T>, change: (this: void, next: T) => void) {
    function item(this: void, id: T) {
        const checked = derived(() => value.value === id);
        function select(this: void) {
            if (value.value !== id) change(id);
        }
        return { checked, select };
    }
    return { value, item };
}
export interface RadioItem {
    readonly checked: ReadonlyRef<boolean>;
    select(this: void): void;
}
function Item(input: Omit<Button, "checked" | "onClick" | "unstyled"> & { item: RadioItem }) {
    const { item, ...rest } = input as OwnedRecord<typeof input>;
    const props: Button = rest;
    props.unstyled = true;
    props.checked = item.checked;
    props.onClick = item.select;
    return createElement("button", props);
}
function Surface(props: NativeIntrinsicElements["div"]) {
    return createElement("div", props);
}
function Thumb(props: Image) {
    return createElement("image", props);
}
export const Slider = { Root: RangeRoot, Track: Surface, Fill: Surface, Thumb };
export const Checkbox = { Root: CheckRoot, Indicator };
export const Switch = { Root: CheckRoot, Thumb };
export const RadioGroup = { Root: Surface, Item, Indicator };
