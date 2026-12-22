import { createElement, type NativeIntrinsicElements } from "../src/elements";
import type { KumiNode, NodeRef } from "../src/element-node";
import type { OwnedRecord } from "../src/owned-collections";
import { derived, ref, shallowRef, type ReadonlyRef } from "../src/reactivity";
import { watch } from "../src/reactive-scope";
import { readPopoverPlacement, type PopoverPlacementOptions } from "../wow/scroll-geometry";

type Button = NativeIntrinsicElements["button"];
type Surface = NativeIntrinsicElements["div"];
export interface PopupOptions {
    disabled?(this: void): boolean;
    /** Return false to decline opening, e.g. when there is no room. */
    prepare?(this: void, trigger: KumiNode<"button">): boolean | void;
    onOpenChange?(this: void, open: boolean): void;
}
export interface PopupState {
    readonly open: ReadonlyRef<boolean>;
    readonly trigger: ReadonlyRef<KumiNode<"button"> | undefined>;
    readonly bind: NodeRef<"button">;
    readonly disabled: ReadonlyRef<boolean>;
    close(this: void): void;
    show(this: void): void;
    toggle(this: void): void;
}

export function usePopover(options?: PopupOptions) {
    const trigger = shallowRef<KumiNode<"button"> | undefined>(undefined);
    const open = ref(false);
    const disabled = derived(() => options?.disabled?.() === true);
    function close(this: void) {
        if (!open.value) return;
        open.value = false;
        options?.onOpenChange?.(false);
    }
    let current: KumiNode<"button"> | undefined;
    const bind: NodeRef<"button"> = (node) => {
        if (current !== undefined && current !== node) close();
        current = node;
        trigger.value = node;
    };
    function show(this: void) {
        const owner = trigger.value;
        if (!owner || disabled.value || options?.prepare?.(owner) === false) return close();
        if (open.value) return;
        open.value = true;
        options?.onOpenChange?.(true);
    }
    function toggle(this: void) {
        if (open.value) close();
        else show();
    }
    if (options?.disabled)
        watch(
            () => disabled.value,
            (value) => {
                if (value) close();
            },
        );
    function place(this: void, geometry: PopoverPlacementOptions) {
        const owner = trigger.value;
        return owner === undefined ? undefined : readPopoverPlacement(owner, geometry);
    }
    return { open, trigger, bind, disabled, close, show, toggle, place };
}
export function useDropdownMenu(options?: PopupOptions) {
    const menu = usePopover(options);
    function choose(this: void, run: (this: void) => void) {
        if (!menu.open.value || menu.disabled.value) return;
        menu.close();
        run();
    }
    return { menu, choose };
}
export interface SelectOptions<T> extends PopupOptions {
    value(this: void): T | undefined;
    onChange(this: void, key: T): void;
}
export function useSelect<T>(options: SelectOptions<T>) {
    const menu = usePopover(options);
    function choose(this: void, key: T) {
        if (!menu.open.value) return;
        menu.close();
        if (!menu.disabled.value && options.value() !== key) options.onChange(key);
    }
    function selected(this: void, key: T) {
        return options.value() === key;
    }
    return { menu, choose, selected };
}
function Trigger(input: Omit<Button, "onClick" | "nodeRef" | "checked" | "disabled"> & { state: PopupState }) {
    const { state, ...rest } = input as OwnedRecord<typeof input>;
    const props: Button = rest;
    props.unstyled = true;
    props.checked = state.open;
    props.disabled = state.disabled;
    props.onClick = state.toggle;
    props.onHide = () => {
        state.close();
        input.onHide?.();
    };
    props.nodeRef = state.bind;
    return createElement("button", props);
}
function Content(input: Omit<Surface, "shown" | "onDismiss"> & { state: PopupState }) {
    const { state, ...rest } = input as OwnedRecord<typeof input>;
    const props: Surface = rest;
    props.shown = state.open;
    props.inside ??= [state.trigger];
    props.onDismiss = state.close;
    props.propagateClicks = false;
    props.propagateMotion ??= false;
    return createElement("div", props);
}
function MenuItem(input: Omit<Button, "onClick"> & { state: PopupState; onSelect(this: void): void }) {
    const { state, onSelect, ...rest } = input as OwnedRecord<typeof input>;
    const props: Button = rest;
    props.unstyled = true;
    props.onClick = () => {
        if (!state.open.value || state.disabled.value) return;
        state.close();
        onSelect();
    };
    return createElement("button", props);
}
function SelectItem<T>(
    input: Omit<Button, "onClick" | "checked" | "value"> & { selection: ReturnType<typeof useSelect<T>>; value: T },
) {
    const { selection, value, ...rest } = input as OwnedRecord<typeof input>;
    const props: Button = rest;
    props.unstyled = true;
    props.checked = derived(() => selection.selected(value));
    props.onClick = () => selection.choose(value);
    return createElement("button", props);
}
function TooltipContent(input: Surface & { state?: PopupState }) {
    const { state, ...rest } = input as OwnedRecord<typeof input>;
    const props: Surface = rest;
    props.propagateClicks = true;
    if (state) props.shown = state.open;
    return createElement("div", props);
}
function TooltipTrigger(input: Omit<Button, "onPointerEnter" | "onPointerLeave" | "nodeRef"> & { state: PopupState }) {
    const { state, ...rest } = input as OwnedRecord<typeof input>;
    const props: Button = rest;
    props.unstyled = true;
    props.nodeRef = state.bind;
    props.onPointerEnter = state.show;
    props.onPointerLeave = state.close;
    props.onHide = () => {
        state.close();
        input.onHide?.();
    };
    return createElement("button", props);
}
export const Popover = { Trigger, Content };
export const DropdownMenu = { Trigger, Content, Item: MenuItem };
export const Select = { Trigger, Content, Item: SelectItem };
export const Tooltip = { Trigger: TooltipTrigger, Content: TooltipContent };
