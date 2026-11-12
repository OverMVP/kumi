import type { ImageAsset } from "./images";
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

interface NativeLayout {
    width?: Binding<number>;
    height?: Binding<number>;
    anchor?: Binding<Anchor>;
    shown?: Binding<boolean>;
    opacity?: Binding<number>;
    className?: string;
}

interface NativeProps {
    frame: NativeLayout;
    image: Omit<NativeLayout, "width" | "height"> & { src: ImageAsset; width?: number; height?: number; alt?: string };
    text: NativeLayout & { value: Binding<string>; font?: string; align?: "LEFT" | "CENTER" | "RIGHT" };
    button: NativeLayout & { value: Binding<string>; disabled?: Binding<boolean>; onClick?(this: void): void };
    editbox: NativeLayout & {
        value: Binding<string>;
        maxLetters?: number;
        onChange?(this: void, value: string): void;
        onBlur?(this: void): void;
    };
}

export type NativeTag = keyof NativeProps;
export interface NativeIntrinsicElements extends NativeProps {
    frame: NativeProps["frame"] & Children;
}

interface Props extends NativeProps {
    page: { title: string; subtitle: string; preview?: UIElement };
    transition: TransitionOptions;
    preview: { title: string; style: Style; footer?: string; tab?: string };
    tab: Choice;
    section: { key: string; title: string; style?: Style };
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
}

type Kind = keyof Props;
export interface Element<K extends Kind> {
    kind: K;
    props: Props[K];
    children: UIElement[];
}

export type UIElement = { [K in Kind]: Element<K> }[Kind];
type Children = { children?: UIElement | UIElement[] };
type Child = UIElement | readonly Child[] | false | undefined;

function flatten(children: readonly Child[], result: UIElement[]) {
    for (const child of children) {
        if (Array.isArray(child)) flatten(child, result);
        else if (child) result.push(child as UIElement);
    }
    return result;
}

export function createElement<K extends NativeTag>(
    this: void, component: K, props: NativeProps[K] | undefined, ...children: Child[]
): Element<K>;
export function createElement<P, E extends UIElement>(
    this: void,
    component: (this: void, props: P) => E,
    props: P | undefined,
    ...children: Child[]
): E;
export function createElement<P>(
    this: void,
    component: NativeTag | ((this: void, props: P) => UIElement),
    props: P | undefined,
    ...children: Child[]
): UIElement {
    const inputs = props === undefined ? {} as P : props;
    const nodes = children.some(child => !child || Array.isArray(child)) ? flatten(children, []) : children as UIElement[];
    if (typeof component === "string") return { kind: component, props: inputs, children: nodes } as UIElement;
    return component({ ...inputs, children: nodes });
}

function define<K extends Kind>(kind: K) {
    return (props: Props[K] & Children): Element<K> => {
        const children = Array.isArray(props.children) ? props.children : props.children ? [props.children] : [];
        return { kind, props, children };
    };
}

export const Page = define("page");
export const Preview = define("preview");
export const Tab = define("tab");
export const Section = define("section");
export const SettingsPage = { Root: Page, Preview, Tab, Section };
export const Transition = define("transition");
export const Panel = Section;
export const Row = define("row");
export const Grid = define("grid");
export const Toggle = define("toggle");
export const Slider = define("slider");
export const Segmented = define("segmented");
const SelectElement = define("select");

function SelectRoot(props: Props["select"] & Children) {
    const root = SelectElement(props);
    const trigger = root.children.find(child => child.kind === "selectTrigger");
    const content = root.children.find(child => child.kind === "selectContent");
    const items = content?.children.flatMap(child => child.kind === "selectItem"
        ? [{ key: child.props.value, label: child.props.label }]
        : []);
    return {
        ...root,
        props: { ...props, placeholder: trigger?.props.placeholder ?? props.placeholder, items: items ?? props.items },
    };
}

export const Select = {
    Root: SelectRoot,
    Trigger: define("selectTrigger"),
    Content: define("selectContent"),
    Item: define("selectItem"),
};
export const Input = define("input");
export const Carousel = define("tiles");
export const ColorPicker = define("color");
export const Note = define("note");
export const Position = define("position");
export const Frame = define("frame");
export const Text = define("text");
export const Image = define("image");
export const NativeSlot = define("custom");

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
