import type { ImageAsset } from "./images";
import type { MountKeyedList } from "./keyed-list";
import type { ReadonlyRef } from "./reactivity";
import type { Result } from "./result";
import type { TransitionOptions } from "./transition";

export type ColumnCount = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface Style {
    height?: number;
    gap?: number;
    columns?: ColumnCount;
    maxScale?: number;
}

export interface Choice {
    key: string;
    label: string;
}

type ConditionValue = boolean | string | number;
type Requirement = { field: string; text: string; equals?: ConditionValue; transition?: "fast" | "base" };

interface FieldProps {
    label: string;
    field: string;
    hint?: string;
    info?: string;
    requires?: Requirement;
}

export interface Anchor {
    point: "TOP" | "BOTTOM" | "LEFT" | "RIGHT" | "CENTER" | "TOPLEFT" | "TOPRIGHT" | "BOTTOMLEFT" | "BOTTOMRIGHT";
    x?: number;
    y?: number;
}

export type Binding<T> = T | ReadonlyRef<T> | ReadonlyRef<Result<T>>;
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;
type HeadingTag = `h${HeadingLevel}`;
const headingLevels: Record<HeadingTag, HeadingLevel> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
export type ElementKey = string | number;

export interface NativeStyle {
    width?: number;
    height?: number;
    fontSize?: number;
    opacity?: number;
}

interface NativeLayout {
    width?: Binding<number>;
    height?: Binding<number>;
    fullWidth?: boolean;
    anchor?: Binding<Anchor>;
    shown?: Binding<boolean>;
    opacity?: Binding<number>;
    className?: string;
    style?: NativeStyle;
}

interface NativeProps {
    frame: NativeLayout & { part?: string };
    image: NativeLayout & { src: ImageAsset; alt?: string };
    text: NativeLayout & {
        value: Binding<string>;
        font?: string;
        fontSize?: Binding<number>;
        color?: Binding<string>;
        align?: "LEFT" | "CENTER" | "RIGHT";
        heading?: HeadingLevel;
    };
    button: NativeLayout & {
        value: Binding<string>;
        ariaLabel?: string;
        unstyled?: boolean;
        disabled?: Binding<boolean>;
        onClick?(this: void): void;
        onPointerEnter?(this: void): void;
        onPointerLeave?(this: void): void;
    };
    editbox: NativeLayout & {
        value: Binding<string>;
        type?: "text" | "search" | "password";
        label?: string;
        placeholder?: string;
        disabled?: Binding<boolean>;
        maxLetters?: number;
        onChange?(this: void, value: string): void;
        onBlur?(this: void): void;
    };
    checkbox: NativeLayout & {
        checked: Binding<boolean>;
        disabled?: Binding<boolean>;
        label: string;
        onChange?(this: void, checked: boolean): void;
    };
    range: NativeLayout & {
        value: Binding<number>;
        disabled?: Binding<boolean>;
        label: string;
        min: number;
        max: number;
        step?: number;
        onChange?(this: void, value: number): void;
    };
    listbox: NativeLayout & {
        value: Binding<string>;
        disabled?: Binding<boolean>;
        label: string;
        items?: readonly Choice[];
        placeholder?: string;
        onChange?(this: void, value: string): void;
    };
}

type LabelProps<Props> = Omit<Props, "value"> & {
    value?: Binding<string>;
    children?: string | number | readonly (string | number)[];
};

type HeadingElements = Record<HeadingTag, LabelProps<Omit<NativeProps["text"], "heading">>>;

type TextInput = NativeProps["editbox"] & { type?: "text" | "search" | "password" };
type CheckboxInput = NativeProps["checkbox"] & { type: "checkbox"; value?: never };
type RangeInput = NativeProps["range"] & { type: "range"; checked?: never };

interface IntrinsicProps extends Omit<NativeProps, "text" | "button">, HeadingElements {
    frame: PropsWithChildren<NativeProps["frame"]>;
    box: PropsWithChildren<NativeProps["frame"]>;
    text: LabelProps<NativeProps["text"]>;
    span: LabelProps<NativeProps["text"]>;
    button: Omit<NativeProps["button"], "value"> & { value?: Binding<string>; children?: UINode };
    input: (TextInput & { checked?: never }) | CheckboxInput | RangeInput;
    select: PropsWithChildren<NativeProps["listbox"]>;
    option: { value: string; children?: string | number };
}

export type NativeIntrinsicElements = { [Tag in keyof IntrinsicProps]: IntrinsicProps[Tag] & { key?: ElementKey } };
export type NativeTag = keyof NativeIntrinsicElements;
export type NativeKind<Tag extends NativeTag> = Tag extends "box" ? "frame"
    : Tag extends HeadingTag | "span" ? "text"
        : Tag extends "input" ? "editbox" | "checkbox" | "range"
            : Tag extends "select" ? "listbox" : Tag extends "option" ? "selectItem" : Tag;

export interface CustomElements {}

interface BuiltInProps extends NativeProps {
    fragment: Record<never, never>;
    keyedList: { mount: MountKeyedList };
    transition: TransitionOptions;
    row: { key?: string };
    grid: { columns: ColumnCount };
    toggle: FieldProps & { default: boolean };
    slider: FieldProps & { default: number; min: number; max: number; unit?: string; step?: number };
    segmented: FieldProps & { default: string; items: Choice[] };
    select: FieldProps & { default: string; items?: Choice[]; placeholder?: string };
    selectTrigger: { placeholder?: string };
    selectContent: { key?: string };
    selectItem: { value: string; label: string };
    input: FieldProps & { default?: string; placeholder?: string; maxLetters?: number };
    tiles: FieldProps & { default: string; items: (Choice & { thumb?: number | string; description?: string })[] };
    color: FieldProps & { source: string };
    note: { text: string };
    position: { title: string; text: string };
    custom: { slot: string; label?: string; anchor?: Anchor };
    slot: NativeLayout & { name: string };
}

type Props = BuiltInProps & CustomElements;
type Kind = keyof Props;
export interface Element<K extends Kind> {
    kind: K;
    key?: ElementKey;
    props: Props[K];
    children: UIElement[];
}

export type UIElement = { [K in Kind]: Element<K> }[Kind];
export type UINode = UIElement | readonly UINode[] | string | number | boolean | null | undefined;
type RenderChild = (this: void, ...args: never[]) => UIElement;
type Children = { children?: UINode };
export type PropsWithChildren<Props extends object = object> = Props & Children;
export type FC<Props extends object = object, Output extends UIElement = UIElement> =
    (this: void, props: PropsWithChildren<Props>) => Output;

function isNodeList(node: UINode): node is readonly UINode[] {
    return node != null && typeof node === "object" && !("kind" in node);
}

function appendChild(child: UINode, result: UIElement[]): void {
    if (isNodeList(child)) {
        // Lua's nil entries can leave holes in a JSX list. Keep the remaining children in order.
        const entries = Object.entries(child);
        entries.sort((left, right) => Number(left[0]) - Number(right[0]));
        for (const [, item] of entries) appendChild(item, result);
    } else if (typeof child === "string" || typeof child === "number") {
        result.push({ kind: "text", props: { value: String(child) }, children: [] });
    } else if (child != null && typeof child !== "boolean") {
        if (child.kind === "fragment" && child.key === undefined) {
            for (const node of child.children) result.push(node);
        } else result.push(child);
    }
}

function normalizeChildren(children?: UINode): UIElement[] {
    if (isNodeList(children)) {
        if (Object.keys(children).length === children.length
            && !children.some(child => child == null || typeof child !== "object" || isNodeList(child)
                || child.kind === "fragment" && child.key === undefined)) {
            return children as UIElement[];
        }
    }
    const nodes: UIElement[] = [];
    appendChild(children, nodes);
    return nodes;
}

function textChildren(nodes: UIElement[]): string {
    let text = "";
    for (const node of nodes) if (node.kind === "text" && typeof node.props.value === "string") text += node.props.value;
    return text;
}

export function createElement<K extends NativeTag>(
    this: void, component: K, props: NativeIntrinsicElements[K] | undefined, ...children: UINode[]
): Element<NativeKind<K>>;
export function createElement<P, E extends UIElement>(
    this: void,
    component: (this: void, props: P) => E,
    props: P | undefined,
    ...children: (UINode | RenderChild)[]
): E;
export function createElement<P>(
    this: void,
    component: NativeTag | ((this: void, props: P) => UIElement),
    props: P | undefined,
    ...children: (UINode | RenderChild)[]
): UIElement {
    const inputs = props === undefined ? {} as P : props;
    const { key } = inputs as { key?: ElementKey };
    const supplied = (inputs as { children?: UINode | RenderChild }).children;
    const child = children.length === 1 ? children[0] : children.length === 0 ? supplied : undefined;
    if (typeof component !== "string" && typeof child === "function") {
        return assignKey(component({ ...inputs, children: child }), key);
    }
    const nodes = normalizeChildren(children.length > 0 ? children as UINode[] : supplied as UINode);
    if (typeof component === "string") {
        if (component === "box") return { kind: "frame", key, props: inputs, children: nodes } as UIElement;
        if (component === "input") {
            const { type } = inputs as NativeIntrinsicElements["input"];
            const kind = type === "checkbox" || type === "range" ? type : "editbox";
            return { kind, key, props: inputs, children: [] } as UIElement;
        }
        if (component === "option") {
            const { value } = inputs as NativeIntrinsicElements["option"];
            return { kind: "selectItem", key, props: { value, label: textChildren(nodes) || value }, children: [] };
        }
        if (component === "select") {
            const items = nodes.flatMap(node => node.kind === "selectItem" ? [{ key: node.props.value, label: node.props.label }] : []);
            const props = inputs as NativeIntrinsicElements["select"];
            return { kind: "listbox", key, props: { ...props, items: props.items ?? items }, children: [] };
        }
        const heading = headingLevels[component as HeadingTag];
        if (component === "text" || component === "span" || component === "button" || heading !== undefined) {
            const kind = component === "button" ? "button" : "text";
            const label = (inputs as { value?: Binding<string> }).value;
            if (component === "button" && (inputs as NativeIntrinsicElements["button"]).unstyled === true) {
                return { kind, key, props: { ...inputs, value: label ?? "" }, children: nodes } as UIElement;
            }
            if (label !== undefined && heading === undefined) return { kind, key, props: inputs, children: nodes } as UIElement;
            return { kind, key, props: { ...inputs, value: label ?? textChildren(nodes), heading }, children: [] } as UIElement;
        }
        return { kind: component, key, props: inputs, children: nodes } as UIElement;
    }
    return assignKey(component({ ...inputs, children: nodes }), key);
}

function assignKey(element: UIElement, key: ElementKey | undefined): UIElement {
    return key === undefined || element.key === key ? element : { ...element, key };
}

export function createNode<K extends Kind>(this: void, kind: K, props: PropsWithChildren<Props[K]>): Element<K> {
    return { kind, props, children: normalizeChildren(props.children) };
}

function define<K extends Kind>(kind: K) {
    return (props: PropsWithChildren<Props[K]>): Element<K> => createNode(kind, props);
}

export const Fragment = define("fragment");
export const Transition = define("transition");
export const Row = define("row");
export const Grid = define("grid");
export const Toggle = define("toggle");
export const Slider = define("slider");
export const Segmented = define("segmented");
const SelectElement = define("select");

function withSelectParts<K extends "select" | "listbox">(root: Element<K>): Element<K> {
    const trigger = root.children.find(child => child.kind === "selectTrigger");
    const content = root.children.find(child => child.kind === "selectContent");
    const items = content?.children.flatMap(child => child.kind === "selectItem"
        ? [{ key: child.props.value, label: child.props.label }]
        : []);
    return {
        ...root,
        props: { ...root.props, placeholder: trigger?.props.placeholder ?? root.props.placeholder, items: items ?? root.props.items },
    };
}

function SelectRoot(this: void, props: PropsWithChildren<Props["select"]>) {
    return withSelectParts(SelectElement(props));
}

export const Select = {
    Root: SelectRoot,
    Trigger: define("selectTrigger"),
    Content: define("selectContent"),
    Item: define("selectItem"),
};
export function Listbox(this: void, props: PropsWithChildren<Props["listbox"]>) {
    return withSelectParts(createElement("listbox", props));
}
export const Input = define("input");
export const Carousel = define("tiles");
export const ColorPicker = define("color");
export const Note = define("note");
export const Position = define("position");
export const Frame = define("frame");
export const Box = Frame;
export const Text = define("text");
export const Image = define("image");
export const NativeSlot = define("custom");
export const Slot = define("slot");

type KeysOfType<State, Value> = {
    [K in keyof State & string]-?: NonNullable<State[K]> extends Value ? K : never;
}[keyof State & string];

type FieldRequirement<State> = Omit<Requirement, "field" | "equals"> & (
    { field: KeysOfType<State, boolean>; equals?: undefined }
    | { [K in KeysOfType<State, ConditionValue>]: { field: K; equals: NonNullable<State[K]> } }[KeysOfType<State, ConditionValue>]
);

type BoundProps<State, K extends "toggle" | "slider" | "segmented" | "select" | "input" | "tiles" | "color", Value> =
    Props[K] & Children & {
        field: KeysOfType<State, Value>;
        requires?: FieldRequirement<State>;
    };

export function fieldsFor<State extends object>() {
    return {
        Toggle: Toggle as (this: void, props: BoundProps<State, "toggle", boolean>) => Element<"toggle">,
        Slider: Slider as (this: void, props: BoundProps<State, "slider", number>) => Element<"slider">,
        Segmented: Segmented as (this: void, props: BoundProps<State, "segmented", string>) => Element<"segmented">,
        Select: {
            ...Select,
            Root: SelectRoot as (this: void, props: BoundProps<State, "select", string>) => Element<"select">,
        },
        Input: Input as (this: void, props: BoundProps<State, "input", string>) => Element<"input">,
        Carousel: Carousel as (this: void, props: BoundProps<State, "tiles", string>) => Element<"tiles">,
        ColorPicker: ColorPicker as (this: void, props: BoundProps<State, "color", readonly [number, number, number]>) => Element<"color">,
    };
}
