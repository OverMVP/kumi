import type { ImageAsset, ImageVerticalGradient, NativeImageLayer } from "./images";
import type { KumiNode, MountedElementKind, NodeRef } from "./element-node";
import type { CssV1Style } from "./css-v1";
import type { StateStyleVariant } from "./style-states";
import { resolveStyleClasses, type ClassNames } from "./style-classes";
import type { LayoutStyle } from "./flex-layout";
import type { GridPlan } from "./grid-tracks";
import type { MountKeyedList } from "./keyed-list";
import { attachMediaReads, markMediaReads, type MediaQuery, type MediaRead } from "./media-query";
import { ownedArray, type OwnedArray, type OwnedLuaArray, type OwnedReadonlyArray, type OwnedRecord } from "./owned-collections";
import { derived, type ReadonlyRef } from "./reactivity";
import type { Failure, Result } from "./result";
import type { RuntimeScope } from "./runtime";
import type { StyleVariables } from "./style-variables";
import { TextBinding, type TextRef } from "./text-children";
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

export interface Anchor {
    point: "TOP" | "BOTTOM" | "LEFT" | "RIGHT" | "CENTER" | "TOPLEFT" | "TOPRIGHT" | "BOTTOMLEFT" | "BOTTOMRIGHT";
    x?: number;
    y?: number;
}

export type Binding<T> = T | ReadonlyRef<T> | ReadonlyRef<Result<T>>;
export type TextureSource = string | number | undefined;
export type TextureCoordinates = readonly [left: number, right: number, bottom: number, top: number];
export type ActionSlot = Readonly<{ kind: "item" | "spell" | "toy"; id: number }>;
export type CooldownValue = Readonly<{ start: number; duration: number; rate: number }>;

declare const nativeCooldownDuration: unique symbol;

/** An opaque client duration object boxed by the platform adapter. The cooldown passes it on without reading it. */
export type NativeCooldown = {
    readonly [nativeCooldownDuration]: true;
    readonly nativeDuration: unknown;
};

declare const nativeStatusBarValue: unique symbol;

/** A numeric value or an opaque number supplied by a native host. */
export type StatusBarValue = number | {
    readonly [nativeStatusBarValue]: true;
    readonly nativeValue: unknown;
};

export interface FocusTarget {
    focus(this: void): boolean;
    blur?(this: void): void;
}

export type FocusRef = (this: void, target?: FocusTarget) => void;

/**
 * Native handles by element kind. A platform adapter fills it in by declaration merging; `@kumi/wow`
 * maps `frame` to its Frame type, `image` to Texture and so on. Kinds it leaves out receive `unknown`.
 */
export interface NativeHandles {}
/** @internal Host-specific renderer bindings. */
export interface NativeElementBindings {}
export type NativeHandle<Kind extends string> = Kind extends keyof NativeHandles ? NativeHandles[Kind] : unknown;
/** Called with the native handle after the element and its children mount, and with nothing when it is released. */
export type ElementRef<Kind extends string> = (this: void, handle?: NativeHandle<Kind>) => void;

export type MouseButton = "LeftButton" | "RightButton" | "MiddleButton" | "Button4" | "Button5";
export interface ClickEvent {
    readonly button: MouseButton;
    readonly shift: boolean;
    readonly ctrl: boolean;
    readonly alt: boolean;
}

type HitTarget = NativeHandle<"frame" | "statusbar" | "button" | "scrollview"> | KumiNode;
export type InsideTarget = HitTarget | ReadonlyRef<HitTarget | undefined>;

export type TooltipLine = string | Readonly<{ text?: string; style?: string; color?: string }>;
export type ElementTooltipContent = string | readonly TooltipLine[]
    | Readonly<{ kind: "item"; id: number; link?: string; itemLevel?: number; itemSuffix?: number; requiredLevel?: number; compare?: boolean }>
    | Readonly<{ kind: "spell"; id: number }>;

export interface ElementTooltip {
    readonly content: ElementTooltipContent | ((this: void) => ElementTooltipContent | undefined);
    readonly delaySeconds?: number;
    readonly position?: "CURSOR" | Anchor;
}

export interface ElementEvents {
    onClick?(this: void, event: ClickEvent): void;
    onPointerEnter?(this: void): void;
    onPointerLeave?(this: void): void;
    onClickOutside?(this: void, event: ClickEvent): void;
    onDismiss?(this: void, reason: "outside" | "escape"): void;
    layerKind?: "transient" | "window";
    dismissOn?: { outside?: boolean; escape?: boolean };
    inside?: readonly InsideTarget[];
    ignoreOutside?: boolean;
    /** Explicitly disabling propagation captures native clicks even without an onClick action. */
    propagateClicks?: boolean;
    /** Set false to block hover on frames behind this surface, independently of clicks. */
    propagateMotion?: boolean;
    tooltip?: ElementTooltip;
}

/** Combine callback refs for one element. */
export function mergeRefs<Handle>(this: void, ...refs: readonly (((this: void, handle?: Handle) => void) | undefined)[]) {
    return (handle?: Handle) => {
        for (const ref of refs) ref?.(handle);
    };
}
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;
type HeadingTag = `h${HeadingLevel}`;
const headingLevels: Record<HeadingTag, HeadingLevel> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
export type ElementKey = string | number;

type LayoutBindings = Omit<LayoutStyle, "display" | "gridTemplateColumns" | "gridTemplateRows" | "gridAutoRows"
    | "gridColumn" | "gridRow" | "gridColumnStart" | "gridRowStart"
    | "position" | "top" | "right" | "bottom" | "left">;
type NativeLayoutStyle = { [Key in keyof LayoutBindings]: Binding<NonNullable<LayoutBindings[Key]>> };

export interface NativeStyle extends NativeLayoutStyle, CssV1Style {
    /** @internal Compiled -kumi-anchor, in native coordinates. */
    anchor?: Anchor;
    display?: LayoutStyle["display"] | "none";
    gridTemplateColumns?: Binding<string>;
    gridTemplateRows?: Binding<string>;
    gridAutoRows?: Binding<string>;
    gridColumn?: Binding<string>;
    gridRow?: Binding<string>;
    /** @internal Plans are shared only while the matching source text is active. */
    gridTemplateColumnsPlan?: GridPlan;
    gridTemplateRowsPlan?: GridPlan;
    gridAutoRowsPlan?: GridPlan;
    zIndex?: number;
    fontSize?: number;
    opacity?: number;
    color?: string;
    backgroundColor?: string;
    stateStyles?: readonly StateStyleVariant[];
    parts?: Readonly<Record<string, import("./style-classes").StyleClass>>;
    before?: NativeStyle;
    after?: NativeStyle;
    animation?: import("../animation/spec").AnimationSpec;
    transitions?: Partial<Record<"color" | "background-color" | "border-color" | "opacity" | "visibility", TransitionOptions>>;
    mediaStyles?: readonly MediaStyleVariant[];
    containerType?: "inline-size";
    containerName?: string;
}

export interface MediaStyleVariant {
    readonly when: MediaQuery<string> | { container: string; minPixels?: number; maxPixels?: number };
    readonly style: Readonly<Omit<NativeStyle, "mediaStyles">>;
}

interface NativeLayout {
    width?: Binding<number>;
    height?: Binding<number>;
    fullWidth?: boolean;
    anchor?: Binding<Anchor>;
    shown?: Binding<boolean>;
    opacity?: Binding<number>;
    id?: string;
    part?: string;
    cssStates?: Readonly<Record<string, Binding<boolean>>>;
    className?: string;
    data?: Readonly<Record<string, string>>;
    [attribute: `data-${string}`]: string | undefined;
    cssVars?: StyleVariables;
    style?: NativeStyle;
}

type ElementLayout<Kind extends MountedElementKind> = NativeLayout & {
    nodeRef?: NodeRef<Kind>;
    nativeBinding?: Kind extends keyof NativeElementBindings ? NativeElementBindings[Kind] : never;
};

interface NativeProps {
    frame: ElementLayout<"frame"> & ElementEvents & {
        ref?: ElementRef<"frame">;
        /** Allow the frame to run snippets installed with secureStateSnippet. */
        secureStateHandler?: true;
        /** The native frame's own scale in parent coordinates. */
        nativeScale?: Binding<number>;
        /** Let a render-only frame anchor to a native aura container without observing its geometry. */
        nativeAuraFollower?: true;
        /** Lay out an owned subtree using authored sizes when a native anchor restricts geometry reads. */
        nativeRelativeLayout?: true;
        /** Lay out this keyed frame directly in its parent CSS container. */
        directKeyedLayout?: true;
        /** Decorative artwork for WoW, reconciled as a single layer without child frames. */
        nativeImageLayers?: Binding<readonly NativeImageLayer[]>;
        /** Use the host's two native nine-slice textures for a rounded fill and decorative 1px border. */
        nativeRoundedArt?: true;
        onShow?(this: void): void;
        onHide?(this: void): void;
    };
    image: ElementLayout<"image"> & ElementEvents & {
        src: ImageAsset;
        alt?: string;
        inheritColor?: boolean;
        verticalGradient?: Binding<ImageVerticalGradient>;
        /** Disable native texture snapping for geometry already measured in physical pixels. */
        nativePixelSnap?: false;
        /** Bind the texture's native desaturated state. */
        nativeDesaturated?: Binding<boolean>;
        /** Replace the mask artwork in place. Takes precedence over CSS mask-image. */
        maskPath?: Binding<string>;
        /** Receives the owned mask, then undefined at unmount. */
        maskRef?: ElementRef<"mask">;
        ref?: ElementRef<"image">;
    };
    texture: Omit<NativeProps["image"], "src"> & {
        src: Binding<TextureSource>;
        /** The part of the texture to draw: left, right, top and bottom, in the order of the native `SetTexCoord`. A binding moves it on a sprite sheet without a new texture. */
        texCoords?: Binding<TextureCoordinates>;
        /** `"ADD"` draws the texture additively: its light adds to what is behind it, as for a glow or a spark. */
        blendMode?: "ADD";
        /** Turn the texture around its center, in radians. Needs a client that rotates textures; elsewhere it is ignored. */
        rotation?: Binding<number>;
        onSourceChange?(this: void, source: TextureSource): void;
    };
    cooldown: NativeLayout & {
        value?: Binding<CooldownValue | NativeCooldown | undefined>;
        /** Defer an out-of-flow, addon-owned cooldown without a ref until its first usable timing. */
        deferMount?: true;
        /** Custom texture for the swipe. With this option the swipe is the sole timer visual unless `countdown` is set. */
        swipeTexture?: string;
        reverse?: boolean;
        /** Show the client's countdown numbers. Defaults to hidden with `swipeTexture` and to the client setting otherwise. */
        countdown?: Binding<boolean>;
        /** Draw the bright leading edge, as on a recharging charge. */
        edge?: boolean;
        /** Draw the dark swipe. Turn it off for an edge-only recharge timer. */
        swipe?: boolean;
        ref?: ElementRef<"cooldown">;
    };
    scrollview: ElementLayout<"scrollview"> & {
        contentHeight: Binding<number>;
        /** Animate mouse-wheel scrolling. Overrides the default view setting. */
        smooth?: boolean;
        ref?: ElementRef<"scrollview">;
        onScroll?(this: void, offset: number): void;
        onShow?(this: void): void;
        onHide?(this: void): void;
    };
    text: ElementLayout<"text"> & ElementEvents & {
        value: Binding<string>;
        /** Apply a native FontString format with one string argument, including an opaque client string. */
        nativeTextFormat?: string;
        /** Limit the visible native FontString lines while retaining ordinary wrapping. */
        nativeMaxLines?: number;
        nativeTextSpacing?: number;
        nativeTextVerticalAlign?: "TOP" | "MIDDLE" | "BOTTOM";
        font?: string;
        fontSize?: Binding<number>;
        color?: Binding<string>;
        align?: "LEFT" | "CENTER" | "RIGHT";
        heading?: HeadingLevel;
        ref?: ElementRef<"text">;
    };
    statusbar: ElementLayout<"statusbar"> & ElementEvents & {
        min: Binding<StatusBarValue>;
        max: Binding<StatusBarValue>;
        value: Binding<StatusBarValue>;
        orientation?: Binding<"HORIZONTAL" | "VERTICAL">;
        smooth?: boolean;
        /** Animate bound changes too. Use resetKey to snap when the source changes. */
        smoothRange?: boolean;
        /** Change the key when a new source owns the bar or an opaque range changes. */
        resetKey?: Binding<number>;
        ref?: ElementRef<"statusbar">;
    };
    button: ElementLayout<"button"> & ElementEvents & {
        value: Binding<string>;
        ariaLabel?: string;
        unstyled?: boolean;
        /** Use the host's two native nine-slice textures for a rounded fill and decorative 1px border. */
        nativeRoundedArt?: true;
        disabled?: Binding<boolean>;
        checked?: Binding<boolean>;
        ref?: ElementRef<"button">;
        /** Maximum pointer hold in seconds for onClick. Pointer drags also suppress onClick. */
        clickMaxDuration?: number;
        secureAction?: Binding<ActionSlot | undefined>;
        /**
         * Use this action bar slot on a hardware click, as the client's action buttons do. Secure paging can move the
         * button to another page; the binding sets the slot outside combat.
         */
        secureActionSlot?: Binding<number | undefined>;
        /**
         * The global name of a secure button that receives this button's clicks with the same mouse button, such as a
         * hidden Blizzard pet or stance button. The target must exist when the button mounts.
         */
        secureClickTarget?: string;
        /**
         * A global frame name, for click bindings such as `SetOverrideBindingClick` and `secureOverrideBindings`.
         * Keep it unique to the addon; the client points the name at the newest frame that takes it.
         */
        name?: string;
        /** Macro text run by a hardware click. Use this in place of `secureAction`. */
        secureMacro?: Binding<string | undefined>;
        /** Select this unit on a left click. The client tracks unit visibility through combat. */
        secureUnit?: string;
        /** Open the client's unit menu from a secure right click. Requires secureUnit. */
        secureUnitMenu?: true;
        /** Let the client target this secure unit with its native ping binding. Requires secureUnit. */
        secureUnitPing?: true;
        /** An anchored secure button keeps its identity and mounts paint and children on its first show. */
        deferContentUntilShown?: true;
        /** Lay out this keyed button directly in its parent CSS container. */
        directKeyedLayout?: true;
        onShow?(this: void): void;
        onHide?(this: void): void;
        onReceiveDrag?(this: void): Result<boolean> | void;
        onMove?(this: void, x: number, y: number): void;
        onMoveEnd?(this: void, x: number, y: number): void;
        onMoveCancel?(this: void): void;
        onDrag?(this: void, offsetY: number): void;
        onDragEnd?(this: void, offsetY: number): void;
        onDragCancel?(this: void): void;
    };
    editbox: ElementLayout<"editbox"> & {
        value: Binding<string>;
        type?: "text" | "search" | "password";
        label?: string;
        placeholder?: string;
        unstyled?: boolean;
        nativeImageLayers?: Binding<readonly NativeImageLayer[]>;
        nativeRoundedArt?: true;
        disabled?: Binding<boolean>;
        maxLetters?: number;
        ref?: FocusRef;
        onChange?(this: void, value: string): void;
        onFocus?(this: void): void;
        onBlur?(this: void): void;
        onEnter?(this: void, value: string): void;
        onEscape?(this: void): void;
    };
    checkbox: ElementLayout<"checkbox"> & {
        checked: Binding<boolean>;
        disabled?: Binding<boolean>;
        label?: string;
        ariaLabel?: string;
        onChange?(this: void, checked: boolean): void;
    };
    range: ElementLayout<"range"> & {
        value: Binding<number>;
        disabled?: Binding<boolean>;
        label: string;
        /** Replace the native artwork without adding another slider or input frame. */
        art?: {
            readonly thumbSize: number;
            render(this: void): { track: UIElement; fill: UIElement; thumb: UIElement };
        };
        /** The label may be presented by the containing field. */
        hideLabel?: true;
        min: Binding<number>;
        max: Binding<number>;
        step?: number;
        onChange?(this: void, value: number): void;
        /** Runs after a pointer adjustment that changed the value. */
        onCommit?(this: void): void;
        /** Discard an unfinished adjustment when the range control hides or becomes disabled. */
        onCancel?(this: void): void;
    };
    listbox: ElementLayout<"listbox"> & {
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
    children?: UINode;
};

type HeadingElements = Record<HeadingTag, LabelProps<Omit<NativeProps["text"], "heading">>>;

type TextInput = NativeProps["editbox"] & { type?: "text" | "search" | "password" };
type CheckboxInput = NativeProps["checkbox"] & { type: "checkbox"; value?: never };
type RangeInput = NativeProps["range"] & { type: "range"; checked?: never };

interface IntrinsicProps extends Omit<NativeProps, "text" | "button">, HeadingElements {
    frame: PropsWithChildren<NativeProps["frame"]>;
    scrollview: PropsWithChildren<NativeProps["scrollview"]>;
    box: PropsWithChildren<NativeProps["frame"]>;
    div: PropsWithChildren<NativeProps["frame"]>;
    text: LabelProps<NativeProps["text"]>;
    span: LabelProps<NativeProps["text"]>;
    button: Omit<NativeProps["button"], "value"> & { value?: Binding<string>; children?: UINode };
    input: (TextInput & { checked?: never }) | CheckboxInput | RangeInput;
    select: PropsWithChildren<NativeProps["listbox"]>;
    option: { value: string; children?: string | number };
}

type WithStyleClasses<Props> = Props extends { className?: string }
    ? Omit<Props, "className"> & { className?: ClassNames }
    : Props;

/** A bindable prop also takes a getter, as in `width={() => size()}`. createElement wraps it with `derived`. */
type GetterOf<Value> = [Extract<Value, ReadonlyRef<unknown>>] extends [never] ? never
    : (this: void) => Exclude<Value, ReadonlyRef<unknown> | ((...args: never[]) => unknown)>;
type AcceptsGetters<Props> = Props extends unknown
    ? { [Name in keyof Props]: Name extends GetterProp ? Props[Name] | GetterOf<Props[Name]> : Props[Name] }
    : never;
type GetterProp = "anchor" | "width" | "height" | "opacity" | "shown" | "nativeScale" | "nativeImageLayers" | "nativeDesaturated" | "maskPath"
    | "verticalGradient" | "src" | "value" | "color" | "fontSize" | "disabled" | "checked" | "secureAction" | "secureActionSlot"
    | "countdown" | "min" | "max";

export type NativeIntrinsicElements = {
    [Tag in keyof IntrinsicProps]: AcceptsGetters<WithStyleClasses<IntrinsicProps[Tag]>> & { key?: ElementKey }
};
export type NativeTag = keyof NativeIntrinsicElements;
export type NativeKind<Tag extends NativeTag> = Tag extends "box" | "div" ? "frame"
    : Tag extends HeadingTag | "span" ? "text"
        : Tag extends "input" ? "editbox" | "checkbox" | "range"
            : Tag extends "select" ? "listbox" : Tag extends "option" ? "selectItem" : Tag;

export interface CustomElements {}

interface BuiltInProps extends NativeProps {
    fragment: Record<never, never>;
    keyedList: { mount: MountKeyedList; stageFirstRow?: true;
        stageRow?(this: void, tree: UIElement, scope: RuntimeScope): StagedRowComplete | undefined };
    transition: TransitionOptions;
    portal: { target?: KumiNode<"frame"> };
    selectItem: { value: string; label: string };
    slot: ElementLayout<"slot"> & { name: string; optional?: true };
}

type CustomTag = Exclude<Extract<keyof CustomElements, string>, NativeTag | keyof BuiltInProps>;
type CustomIntrinsicElements = {
    [Tag in CustomTag]: PropsWithChildren<CustomElements[Tag]> & { key?: ElementKey };
};

export type IntrinsicElements = NativeIntrinsicElements & CustomIntrinsicElements;
export type IntrinsicTag = keyof IntrinsicElements;
export type IntrinsicKind<Tag extends IntrinsicTag> = Tag extends NativeTag ? NativeKind<Tag> : Tag;

type Props = BuiltInProps & CustomElements;
type Kind = keyof Props;
export interface Element<K extends Kind> {
    kind: K;
    key?: ElementKey;
    props: Props[K];
    children: UIElement[];
    readonly mediaReads?: readonly MediaRead[];
}

export type UIElement = { [K in Kind]: Element<K> }[Kind];
type StagedRowComplete = (this: void, failure?: Failure) => void;
export type UINode = UIElement | readonly UINode[] | TextRef | string | number | boolean | null | undefined;
type RenderChild = (this: void, ...args: never[]) => UIElement;
type Children = { children?: UINode };
export type PropsWithChildren<Props extends object = object> = Props & Children;
export type FC<Props extends object = object, Output extends UIElement = UIElement> =
    (this: void, props: PropsWithChildren<Props>) => Output;

function isElement(node: UINode): node is UIElement {
    return node != null && typeof node === "object" && "kind" in node;
}

// A Lua sequence may have keys beyond its length boundary. Never rely on
// the length alone for a list containing conditional children.
function nodeListLength(node: readonly UINode[] | TextRef): number | undefined {
    if (Object.getOwnPropertyDescriptor(node, "length") !== undefined && Array.isArray(node)) return (node as OwnedLuaArray<UINode>).length;
    if (node.constructor !== undefined || Object.getOwnPropertyDescriptor(node, "value") !== undefined) return;
    const list = node as OwnedLuaArray<UINode>;
    const keys = Object.keys(list) as OwnedArray<string | number>;
    // N distinct integer keys in [1, N] cover every slot, even when Lua's # is ambiguous.
    const length = keys.length;
    let dense = true;
    for (const key of keys) {
        if (typeof key !== "number") return;
        if (key < 1 || key > length) dense = false;
    }
    return dense ? length : -1;
}

function appendChild(child: UINode, result: OwnedArray<UIElement>): void {
    if (child == null || typeof child === "boolean" || typeof child === "function") return;
    if (typeof child === "string" || typeof child === "number") {
        result.push({ kind: "text", props: { value: String(child) }, children: [] });
    } else if (isElement(child)) {
        if (child.kind === "fragment" && child.key === undefined) {
            for (const node of child.children as OwnedArray<UIElement>) result.push(node);
        } else result.push(child);
    } else {
        const length = nodeListLength(child);
        if (length === undefined) {
            result.push({ kind: "text", props: { value: new TextBinding([child as TextRef]) }, children: [] });
        } else if (length >= 0) {
            for (const item of child as OwnedReadonlyArray<UINode>) appendChild(item, result);
        } else {
            const entries = Object.entries(child as OwnedLuaArray<UINode>);
            entries.sort((left, right) => Number(left[0]) - Number(right[0]));
            for (const [, item] of entries) appendChild(item, result);
        }
    }
}

function normalizeChildren(children?: UINode): OwnedArray<UIElement> {
    if (children != null && typeof children === "object" && !isElement(children) && (nodeListLength(children) ?? -1) >= 0
        && !(children as OwnedReadonlyArray<UINode>).some(child => !isElement(child) || child.kind === "fragment" && child.key === undefined)) {
        return children as OwnedArray<UIElement>;
    }
    const nodes = ownedArray<UIElement>();
    appendChild(children, nodes);
    return nodes;
}

function textChildren(nodes: UIElement[]): Binding<string> {
    let text = "";
    let parts: OwnedArray<Binding<string>> | undefined;
    function collect(children: UIElement[]): void {
        for (const node of children as OwnedArray<UIElement>) {
            if (node.kind === "fragment") collect(node.children);
            else if (node.kind === "text") {
                const { value } = node.props;
                if (parts) parts.push(value);
                else if (typeof value === "string") text += value;
                else parts = (text === "" ? [value] : [text, value]) as OwnedArray<Binding<string>>;
            }
        }
    }
    collect(nodes);
    return parts ? TextBinding.join(parts) : text;
}

function optionLabel(nodes: OwnedReadonlyArray<UIElement>): string {
    let text = "";
    for (const node of nodes) if (node.kind === "text" && typeof node.props.value === "string") text += node.props.value;
    return text;
}

const getterProps = ["anchor", "width", "height", "opacity", "shown", "nativeScale", "nativeImageLayers", "nativeDesaturated", "maskPath",
    "verticalGradient", "src", "value", "color", "fontSize", "disabled", "checked", "secureAction", "secureActionSlot", "countdown",
    "min", "max"] as unknown as OwnedReadonlyArray<string>;

/** Turn getter props of a native element into getter refs. JSX props are a fresh table, so they change in place. */
function wrapGetters(props: Record<string, unknown>) {
    for (const name of getterProps) {
        const value = props[name];
        if (typeof value === "function") props[name] = derived(value as (this: void) => unknown);
    }
}

function wrapGetter(props: Record<string, unknown>, key: string) {
    const value = props[key];
    if (typeof value === "function") props[key] = derived(value as (this: void) => unknown);
}

/** @internal The compiler supplies a fresh props object and only the possible getter names.
 * The ordinary createElement path still owns borrowed inputs. */
export function jsxNativeLeaf(this: void, kind: "text" | "image" | "texture" | "statusbar" | "cooldown" | "frame" | "button" | "editbox",
    input: Record<string, unknown>, first?: string, second?: string, third?: string): UIElement {
    prepareNativeProps(input, first, second, third);
    if ((kind === "text" || kind === "button") && input.value === undefined) input.value = "";
    return { kind, key: input.key, props: input, children: [] } as UIElement;
}

function prepareNativeProps(input: Record<string, unknown>, first?: string, second?: string, third?: string) {
    if (first !== undefined) wrapGetter(input, first);
    if (second !== undefined) wrapGetter(input, second);
    if (third !== undefined) wrapGetter(input, third);
    const props = input as { className?: ClassNames; style?: NativeStyle };
    if (props.className !== undefined && typeof props.className !== "string") {
        const resolved = resolveStyleClasses(props.className, props.style);
        props.style = resolved.style;
        props.className = resolved.className;
    }
}

/** @internal Evaluate children before normalizing them. Fixed inputs preserve nil holes without packing varargs. */
export function jsxChildren(this: void, a?: UINode, b?: UINode, c?: UINode, d?: UINode, e?: UINode, f?: UINode) {
    const nodes = ownedArray<UIElement>();
    appendChild(a, nodes);
    if (b !== undefined) appendChild(b, nodes);
    if (c !== undefined) appendChild(c, nodes);
    if (d !== undefined) appendChild(d, nodes);
    if (e !== undefined) appendChild(e, nodes);
    if (f !== undefined) appendChild(f, nodes);
    return nodes;
}

/** @internal Evaluate all siblings before walking any nested lists. */
export function jsxWideChildren(this: void, a: UINode, b: UINode, c: UINode, d: UINode, e: UINode, f: UINode,
    g: UINode, h?: UINode, i?: UINode, j?: UINode, k?: UINode, l?: UINode) {
    const nodes = jsxChildren(a, b, c, d, e, f);
    appendChild(g, nodes);
    if (h !== undefined) appendChild(h, nodes);
    if (i !== undefined) appendChild(i, nodes);
    if (j !== undefined) appendChild(j, nodes);
    if (k !== undefined) appendChild(k, nodes);
    if (l !== undefined) appendChild(l, nodes);
    return nodes;
}

/** @internal Only for fresh JSX inputs. Capture the key before invoking user code. */
export function jsxComponent(this: void, component: (this: void, props: Record<string, unknown>) => UIElement,
    input: Record<string, unknown>, children?: OwnedArray<UIElement>): UIElement {
    if (children === undefined && input.children !== undefined) return createElement(component, input);
    const key = input.key as ElementKey | undefined;
    input.children = children === undefined ? ownedArray<UIElement>() : denseChildren(children);
    const mark = markMediaReads();
    const element = component(input);
    return attachMediaReads(key === undefined ? element : assignKey(element, key), mark);
}

function denseChildren(children: OwnedArray<UIElement>) {
    for (const child of children) {
        if (child.kind === "fragment" && child.key === undefined) {
            return normalizeChildren(children);
        }
    }
    return children;
}

/** @internal Unstyled buttons retain normalized children and an independent caption. */
export function jsxNativeButton(this: void, input: Record<string, unknown> & Partial<Props["button"]>, children: OwnedArray<UIElement>,
    first?: string, second?: string, third?: string): UIElement {
    prepareNativeProps(input, first, second, third);
    if (input.value === undefined) input.value = "";
    return { kind: "button", key: input.key as ElementKey | undefined, props: input as Props["button"], children: denseChildren(children) };
}

/** @internal Only JSX elements, never nullable expressions or lists. A component can still return a fragment. */
export function jsxNativeFrame(this: void, input: Record<string, unknown>, children: OwnedArray<UIElement>,
    first?: string, second?: string, third?: string): UIElement {
    prepareNativeProps(input, first, second, third);
    return { kind: "frame", key: input.key, props: input, children: denseChildren(children) } as UIElement;
}

export function createElement<K extends IntrinsicTag>(
    this: void, component: K, props: IntrinsicElements[K] | (K extends NativeTag ? undefined : never), ...children: UINode[]
): Element<IntrinsicKind<K>>;
export function createElement<P, E extends UIElement>(
    this: void,
    component: (this: void, props: P) => E,
    props: P | undefined,
    ...children: (UINode | RenderChild)[]
): E;
export function createElement<P>(
    this: void,
    component: IntrinsicTag | ((this: void, props: P) => UIElement),
    props: P | undefined,
    ...children: (UINode | RenderChild)[]
): UIElement {
    let inputs = props === undefined ? {} as P : props;
    const { key } = inputs as { key?: ElementKey };
    const supplied = (inputs as { children?: UINode | RenderChild }).children;
    // Lua's array length can skip explicit children after nil entries.
    const hasChildren = children.length > 0 || Object.keys(children).length > 0;
    const child = hasChildren ? children[0] : supplied;
    if (typeof component !== "string" && typeof child === "function"
        && (!hasChildren || Object.keys(children).length === 1)) {
        const mark = markMediaReads();
        return attachMediaReads(assignKey(component({ ...inputs as OwnedRecord<P & object>, children: child }), key), mark);
    }
    const nodes = normalizeChildren(hasChildren ? children as UINode[] : supplied as UINode);
    if (typeof component === "string") {
        wrapGetters(inputs as Record<string, unknown>);
        const { className, style } = inputs as { className?: ClassNames; style?: NativeStyle };
        if (className !== undefined && typeof className !== "string") {
            inputs = { ...inputs as OwnedRecord<P & object>, ...resolveStyleClasses(className, style) };
        }
        if (component === "box" || component === "div") return { kind: "frame", key, props: inputs, children: nodes } as UIElement;
        if (component === "input") {
            const { type } = inputs as NativeIntrinsicElements["input"];
            const kind = type === "checkbox" || type === "range" ? type : "editbox";
            return { kind, key, props: inputs, children: [] } as UIElement;
        }
        if (component === "option") {
            const { value } = inputs as NativeIntrinsicElements["option"];
            const label = optionLabel(nodes);
            return { kind: "selectItem", key, props: { value, label: label !== "" ? label : value }, children: [] };
        }
        if (component === "select") {
            const items = nodes.flatMap(node => node.kind === "selectItem" ? [{ key: node.props.value, label: node.props.label }] : []);
            const props = inputs as PropsWithChildren<NativeProps["listbox"]>;
            return { kind: "listbox", key, props: { ...props as OwnedRecord<typeof props>, items: props.items ?? items }, children: [] };
        }
        const heading = headingLevels[component as HeadingTag];
        if (component === "text" || component === "span" || component === "button" || heading !== undefined) {
            const kind = component === "button" ? "button" : "text";
            const label = (inputs as { value?: Binding<string> }).value;
            if (component === "button" && (inputs as NativeIntrinsicElements["button"]).unstyled === true) {
                return { kind, key, props: { ...inputs as OwnedRecord<P & object>, value: label ?? "" }, children: nodes } as UIElement;
            }
            if (label !== undefined && heading === undefined) return { kind, key, props: inputs, children: nodes } as UIElement;
            return { kind, key, props: { ...inputs as OwnedRecord<P & object>, value: label ?? textChildren(nodes), heading }, children: [] } as UIElement;
        }
        return { kind: component, key, props: inputs, children: nodes } as UIElement;
    }
    const mark = markMediaReads();
    return attachMediaReads(assignKey(component({ ...inputs as OwnedRecord<P & object>, children: nodes }), key), mark);
}

function assignKey(element: UIElement, key: ElementKey | undefined): UIElement {
    return key === undefined || element.key === key ? element : { ...element as OwnedRecord<UIElement>, key };
}

export function createNode<K extends Kind>(this: void, kind: K, props: PropsWithChildren<Props[K]>): Element<K> {
    return { kind, props, children: normalizeChildren(props.children) };
}

function define<K extends Kind>(kind: K) {
    return (props: PropsWithChildren<Props[K]>): Element<K> => createNode(kind, props);
}

export const Fragment = define("fragment");
export const Transition = define("transition");
/** A host widget placed in the view; like the intrinsic elements it takes style classes. */
export const Slot = (props: WithStyleClasses<PropsWithChildren<Props["slot"]>>): Element<"slot"> => {
    const { className, style } = props;
    return createNode("slot", (className === undefined || typeof className === "string" ? props
        : { ...props as OwnedRecord<typeof props>, ...resolveStyleClasses(className, style) }) as PropsWithChildren<Props["slot"]>);
};
export const Portal = define("portal");
