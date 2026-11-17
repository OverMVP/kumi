import type { Anchor, Binding, Element, Job, Runtime, RuntimeScope, StatusBarValue, TransitionOptions, UIElement } from "../src";
import { bindValue } from "../src/bindings";
import { bindImageSize, imageSize, positiveImageDimension } from "../src/images";
import { withReactiveScope } from "../src/reactive-scope";
import { fail, ok, type Failure, type Result } from "../src/result";
import { extendStyleEnvironment, resolveStyleValue, styleValue, type StyleEnvironment, type StyleVariables } from "../src/style-variables";
import { hexToRGB } from "../utils/colors";
import { createFrame, type FontString, type FrameMap, type FrameParent, type StatusBar, type Texture } from "./frames";
import { canAccessRegion } from "./frame-access";
import { frameStrata, maximumFrameLevel, type FrameStrata } from "./frame-layer";
import { mountScrollView, type CreateScrollArea } from "./scroll-view";
import { bindButtonDrag } from "./button-drag";
import { bindElementEvents, hasElementInput, type NativeElementEventHost } from "./element-events";
import { api, isSecret, reveal } from "./native";
import { rawField } from "./lua-table";
import { protect } from "./protect";
import { animateVisibility } from "./transition";
import { attachLayoutItem, mountLayoutRoot, NativeLayoutItem, type NativeLayoutGroup } from "./layout-view";
import { finishViewNode, mountLogicalGroup, mountViewNode, orderLogicalRows, type LogicalGroup, type LogicalNode } from "./view-nodes";
import { bindStatePaint, createNativePaintState, type NativePaintState, type NativeStateColor } from "./state-paint";
import type { FlexNode } from "../src/flex-layout";

type Frame = FrameMap["Frame"];
declare const GameFontNormal: Parameters<FrameMap["EditBox"]["SetFontObject"]>[0];
type Region = Pick<FontString, "ClearAllPoints" | "SetWidth" | "SetHeight" | "SetSize" | "SetPoint" | "SetShown" | "IsShown"
    | "SetAlpha" | "GetSize" | "IsForbidden" | "GetObjectType">;
type LayoutParent = NativeLayoutGroup | NativeLayoutItem;
/** Layout props shared by every native element. Each kind keeps its own typed `ref`. */
type Layout = Pick<Element<"frame">["props"], "width" | "height" | "fullWidth" | "anchor" | "shown" | "opacity" | "style">;
type StatusBarProps = Element<"statusbar">["props"];
type NativeStatusBarValue = Parameters<StatusBar["SetValue"]>[0];
const headingSizes = [24, 20, 18, 16, 14, 12] as const;

declare module "../src/elements" {
    /** Native handles passed to JSX `ref` callbacks in WoW. */
    interface NativeHandles {
        frame: Frame;
        scrollview: Frame;
        image: Texture;
        text: FontString;
        statusbar: StatusBar;
        button: FrameMap["Button"];
        editbox: FrameMap["EditBox"];
        checkbox: FrameMap["CheckButton"];
        range: FrameMap["Slider"];
        listbox: FrameMap["DropdownButton"];
        slot: Frame | FontString;
    }
}

/** Pass the mounted handle to the element's ref and clear it when the mount is released. */
function attachRef<Handle>(scope: RuntimeScope, ref: ((this: void, handle?: Handle) => void) | undefined, handle: Handle): Failure | undefined {
    if (!ref) return;
    const attached = scope.protect(() => ref(handle));
    if (!attached.ok) return attached;
    scope.onDispose(() => ref(undefined));
}
export interface NativeRootLayer {
    readonly strata: FrameStrata;
    readonly level?: number;
}

export interface NativeViewOptions {
    bindings?: "manual";
    /**
     * Apply a strata and optional absolute frame level to the native root at mount time.
     * An explicit level takes precedence over the root's `style.zIndex`.
     * @example
     * mountNative(parent, runtime, render, { rootLayer: { strata: "DIALOG", level: 40 } });
     */
    rootLayer?: NativeRootLayer;
    theme?: StyleVariables;
    elementEvents?: NativeElementEventHost;
    portalRoot?: Frame;
    reduceMotion?(this: void): boolean;
    scrollArea?: CreateScrollArea;
    /**
     * Create a native button with host-owned art and a native FontString for its label.
     * Return undefined to use the stock template. The renderer skips this factory for unstyled buttons.
     */
    createButton?(this: void, parent: Frame, props: Element<"button">["props"], scope: RuntimeScope): FrameMap["Button"] | undefined;
    frame?(this: void, frame: Frame, props: Element<"frame">["props"], scope: RuntimeScope): void;
    text?(this: void, text: FontString, props: Element<"text">["props"], scope: RuntimeScope): void;
    fontSize?(this: void, text: FontString, size: number): void;
    statusbar?(this: void, bar: StatusBar, props: StatusBarProps, scope: RuntimeScope): void;
    image?(this: void, texture: Texture, parent: Frame, props: Element<"image">["props"]): void;
    input?(this: void, edit: FrameMap["EditBox"], props: Element<"editbox">["props"], scope: RuntimeScope): void;
    slot?(this: void, parent: Frame, name: string, scope: RuntimeScope): Frame | FontString | undefined;
}

type MountOptions = NativeViewOptions & { newEventScope(this: void): RuntimeScope };

function bind<T extends string | boolean | number | Anchor>(scope: RuntimeScope, value: Binding<T>,
    apply: (this: void, value: T) => void) {
    return bindValue(scope, value, apply, (previous, current) => !isSecret(previous) && !isSecret(current) && previous === current);
}

function drawOrder(order: number): number {
    return Math.max(-8, Math.min(7, order));
}

function placeFrame(frame: Region & Pick<Frame, "SetFrameLevel">, parent: FrameParent, props: Layout,
    scope: RuntimeScope, motion?: TransitionOptions, skipStyleLevel = false, flex?: LayoutParent, paint?: NativePaintState) {
    const order = skipStyleLevel ? undefined : props.style?.zIndex;
    if (order !== undefined && Number.isInteger(order)) {
        const owner = parent as FrameParent & Partial<Pick<Frame, "GetFrameLevel">>;
        const level = reveal(owner.GetFrameLevel?.());
        if (level !== undefined) frame.SetFrameLevel(Math.max(0, Math.min(maximumFrameLevel, level + 1 + order)));
    }
    return place(frame, parent, props, scope, motion, flex, undefined, undefined, paint);
}

function place(region: Region, parent: FrameParent, props: Layout, scope: RuntimeScope, motion?: TransitionOptions,
    flex?: LayoutParent, measure?: FlexNode["measure"], minContentWidth?: FlexNode["minContentWidth"], paint?: NativePaintState) {
    const attached = flex !== undefined && !(flex instanceof NativeLayoutItem) && props.anchor === undefined
        ? attachLayoutItem(flex, region, parent, props, scope, false, measure, false, minContentWidth)
        : undefined;
    if (attached?.ok === false) return attached;
    const item = flex instanceof NativeLayoutItem ? flex : attached?.value;
    let point: Anchor["point"] | undefined;
    let x = 0, y = 0, motionOffset = 0;
    let opacity = 1, motionAlpha = 1;
    let stateOpacity: number | undefined, lastAlpha: number | undefined;
    const width = props.width ?? props.style?.width;
    const height = props.height ?? props.style?.height;
    const baseOpacity = props.opacity ?? props.style?.opacity;
    const drawAlpha = paint?.usesOpacity === true ? () => {
        const next = (stateOpacity ?? opacity) * motionAlpha;
        if (lastAlpha === next) return;
        region.SetAlpha(next);
        lastAlpha = next;
    } : undefined;
    const anchor = (at: Anchor["point"], x: number, y: number) => {
        if (!props.fullWidth) {
            region.SetPoint(at, parent, at, x, y);
            return;
        }
        const left = at.startsWith("TOP") ? "TOPLEFT" : at.startsWith("BOTTOM") ? "BOTTOMLEFT" : "LEFT";
        const right = at.startsWith("TOP") ? "TOPRIGHT" : at.startsWith("BOTTOM") ? "BOTTOMRIGHT" : "RIGHT";
        region.SetPoint(left, parent, left, x, y);
        region.SetPoint(right, parent, right, x, y);
    };
    const anchored = item?.inFlow ? undefined : bind(scope, props.anchor ?? { point: "CENTER" }, next => {
        const nextX = next.x ?? 0, nextY = next.y ?? 0;
        if (point === next.point && x === nextX && y === nextY) return;
        if (point !== undefined && point !== next.point) region.ClearAllPoints();
        point = next.point;
        x = nextX;
        y = nextY;
        anchor(point, x, y + motionOffset);
    });
    const layoutFailure = anchored
        ?? (item === undefined && !props.fullWidth && width !== undefined ? bind(scope, width, value => {
            if (value !== "auto") region.SetWidth(value);
        }) : undefined)
        ?? (item === undefined && height !== undefined ? bind(scope, height, value => {
            if (value !== "auto") region.SetHeight(value);
        }) : undefined)
        ?? (baseOpacity !== undefined ? bind(scope, baseOpacity, value => {
            const next = reveal(value);
            if (next === undefined) return;
            opacity = next;
            if (drawAlpha === undefined) region.SetAlpha(opacity * motionAlpha);
            else drawAlpha();
        }) : undefined);
    if (layoutFailure) return layoutFailure;
    if (drawAlpha !== undefined && paint !== undefined) {
        const opacityPaint = scope.watchEffect(() => {
            const next = reveal(paint.current().opacity);
            stateOpacity = next;
            drawAlpha();
        });
        if (!opacityPaint.ok) return opacityPaint;
    }
    const applyShown = (shown: boolean) => {
        if (item === undefined) region.SetShown(shown);
        else if (!isSecret(shown)) item.visibility(shown);
    };
    const visibilityTarget = motion && (baseOpacity !== undefined || drawAlpha !== undefined || item !== undefined) ? {
        SetShown(this: object, shown: boolean) { applyShown(shown); },
        SetAlpha(this: object, alpha: number) {
            motionAlpha = alpha;
            if (drawAlpha === undefined) region.SetAlpha(opacity * motionAlpha);
            else drawAlpha();
        },
    } : region;
    const show = motion ? animateVisibility(visibilityTarget, parent, scope, motion, offset => {
        motionOffset = offset;
        if (!item?.inFlow) anchor(point ?? "CENTER", x, y + offset);
    }) : applyShown;
    if (motion || (item === undefined && props.shown !== undefined)) return bind(scope, props.shown ?? true, show);
}

function bindColor(scope: RuntimeScope, color: Binding<string>, environment: StyleEnvironment | undefined,
    apply: (this: void, color: string) => void): Failure | undefined {
    if (isSecret(color)) return;
    if (typeof color === "string" && !color.startsWith("var(")) {
        apply(color);
        return;
    }
    let previous: string | undefined;
    const subscription = scope.watchEffect(() => {
        const value = styleValue(color, isSecret);
        if (!value.ok) return value;
        if (value.value === undefined) return;
        const resolved = resolveStyleValue(value.value, environment);
        if (!resolved.ok) return resolved;
        const next = resolved.value ?? "";
        if (isSecret(next) || previous === next) return;
        apply(next);
        previous = next;
    });
    return subscription.ok ? undefined : subscription;
}

function mountBackground(frame: Frame, color: string | undefined, scope: RuntimeScope, environment?: StyleEnvironment) {
    if (color === undefined) return;
    const texture = frame.CreateTexture(undefined, "BACKGROUND", undefined, -8);
    texture.SetAllPoints(frame);
    return bindColor(scope, color, environment, value => {
        const channels = hexToRGB(value);
        if (channels === undefined) {
            texture.Hide();
            return;
        }
        texture.SetColorTexture(channels[0], channels[1], channels[2], 1);
        texture.Show();
    });
}

/** Box a WoW number so application refs can publish it without comparing the number. */
export function statusBarValue(this: void, value: NativeStatusBarValue): StatusBarValue {
    return { nativeValue: value } as StatusBarValue;
}

function readStatusBarBinding(binding: Binding<StatusBarValue>): Result<StatusBarValue> {
    if (typeof binding === "number" || "nativeValue" in binding) return ok(binding);
    const value = binding.value;
    return typeof value === "object" && "ok" in value ? value : ok(value);
}

function unwrapStatusBarValue(value: StatusBarValue): NativeStatusBarValue {
    return typeof value === "number" ? value : value.nativeValue as NativeStatusBarValue;
}

function bindStatusBar(scope: RuntimeScope, bar: StatusBar, { min, max, value, smooth }: StatusBarProps): Failure | undefined {
    const interpolation = smooth ? api.Enum?.StatusBarInterpolation?.ExponentialEaseOut : undefined;
    let previousMin: StatusBarValue | undefined;
    let previousMax: StatusBarValue | undefined;
    let previousValue: StatusBarValue | undefined;
    const subscription = scope.watchEffect(() => {
        const nextMin = readStatusBarBinding(min);
        const nextMax = readStatusBarBinding(max);
        const nextValue = readStatusBarBinding(value);
        if (!nextMin.ok) return nextMin;
        if (!nextMax.ok) return nextMax;
        if (!nextValue.ok) return nextValue;

        // Compare plain numbers and wrapper identities only. The payload reaches native setters directly.
        const boundsChanged = previousMin !== nextMin.value || previousMax !== nextMax.value;
        if (boundsChanged) bar.SetMinMaxValues(unwrapStatusBarValue(nextMin.value), unwrapStatusBarValue(nextMax.value));
        if (boundsChanged || previousValue !== nextValue.value) {
            bar.SetValue(unwrapStatusBarValue(nextValue.value), interpolation);
        }
        previousMin = nextMin.value;
        previousMax = nextMax.value;
        previousValue = nextValue.value;
    });
    return subscription.ok ? undefined : subscription;
}

function onlyChild(node: Element<"transition">) {
    return node.children.length === 1 ? node.children[0] : undefined;
}

function mountPortal(parent: Frame, node: Element<"portal">, scope: RuntimeScope, options: MountOptions,
    group: LogicalGroup, environment?: StyleEnvironment): Failure | undefined {
    const target = node.props.target === undefined ? options.portalRoot ?? rawField<Frame>(api, "UIParent") : node.props.target.native;
    if (target === undefined || !accessibleLayerRegion(target) || !unprotected(target)) {
        return fail("A native portal needs an accessible unprotected root");
    }
    const portal = createFrame("Frame", undefined, target);
    const owner = scope.fork();
    owner.onDispose(() => portal.Hide());
    portal.SetAllPoints(target);
    function updateVisibility(this: void) {
        const shown = typeof parent.IsVisible === "function" ? reveal(parent.IsVisible()) : reveal(parent.IsShown());
        portal.SetShown(shown === true);
    }
    updateVisibility();
    const observation = bindElementEvents(parent, { onShow: updateVisibility, onHide: updateVisibility }, owner,
        options.newEventScope, options.elementEvents, undefined, true);
    if (observation !== undefined) return observation;
    const branch = mountLogicalGroup(owner, group);
    for (const child of node.children) {
        const failure = mountChild(portal, child, owner, options, branch, undefined, environment);
        if (failure !== undefined) return failure;
    }
}

function bindRegionEvents(parent: Frame, region: Region, props: Element<"text">["props"] | Element<"image">["props"],
    scope: RuntimeScope, options: MountOptions, logical: LogicalNode, paint?: NativePaintState) {
    if (!hasElementInput(props) && paint?.needs("hover") !== true && paint?.needs("active") !== true) return;
    const input = createFrame("Frame", undefined, parent);
    input.SetAllPoints(region);
    logical.hitTarget = input;
    scope.onDispose(() => input.Hide());
    const { shown } = props;
    if (shown !== undefined) {
        const failure = bind(scope, shown, value => input.SetShown(value));
        if (failure) return failure;
    }
    return bindElementEvents(input, props, scope, options.newEventScope, options.elementEvents, undefined, false, logical, paint);
}

function bindControlPaint(frame: Frame, paint: NativePaintState | undefined, scope: RuntimeScope, options: MountOptions,
    motion?: TransitionOptions, environment?: StyleEnvironment, color?: NativeStateColor) {
    if (paint === undefined) return;
    return bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion }, { parent: frame, anchor: frame }, color)
        ?? bindElementEvents(frame, {}, scope, options.newEventScope, options.elementEvents, undefined, true, undefined, paint);
}

function mountFrame(frame: Frame, parent: FrameParent, node: Element<"frame">, scope: RuntimeScope,
    options: MountOptions, group: LogicalGroup, motion?: TransitionOptions, environment?: StyleEnvironment, skipStyleLevel = false,
    flow?: NativeLayoutGroup): Failure | undefined {
    const display = node.props.style?.display;
    const container = display === "flex" || display === "grid";
    const flex = flow !== undefined && node.props.anchor === undefined
        ? attachLayoutItem(flow, frame, parent, node.props, scope, container)
        : container ? mountLayoutRoot(frame, parent, node.props, scope) : undefined;
    if (flex?.ok === false) return flex;
    const paint = createNativePaintState(node.props.style);
    const placed = placeFrame(frame, parent, node.props, scope, motion, skipStyleLevel, flex?.value, paint)
        ?? (paint === undefined ? mountBackground(frame, node.props.style?.backgroundColor, scope, environment)
            : bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion }, { parent: frame, anchor: frame }));
    if (placed) return placed;
    options?.frame?.(frame, node.props, scope);
    const logical = mountViewNode(scope, group, "frame", frame, node.props);
    for (const child of node.children) {
        const failure = mountChild(frame, child, scope, options, logical, undefined, environment,
            container ? flex?.value.group : undefined);
        if (failure) return failure;
    }
    return attachRef(scope, node.props.ref, frame)
        ?? bindElementEvents(frame, node.props, scope, options.newEventScope, options.elementEvents, undefined, false, logical, paint)
        ?? finishViewNode(scope, logical, node.props.nodeRef);
}

function mountChild(parent: Frame, node: UIElement, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    motion?: TransitionOptions, inherited?: StyleEnvironment, flow?: NativeLayoutGroup): Failure | undefined {
    const environment = "cssVars" in node.props ? extendStyleEnvironment(inherited, node.props.cssVars, isSecret) : inherited;
    if (node.kind !== "frame" && "style" in node.props && node.props.style && "display" in node.props.style) {
        return fail("Layout containers require a native frame");
    }
    switch (node.kind) {
        case "fragment": {
            for (const child of node.children) {
                const failure = mountChild(parent, child, scope, options, group, motion, environment, flow);
                if (failure) return failure;
            }
            return;
        }
        case "keyedList": {
            const list = mountLogicalGroup(scope, group);
            if (flow !== undefined) return mountLayoutRows(parent, node, scope, flow, options, list, motion, environment);
            return node.props.mount(scope, {
                mount: (tree, rowScope) => {
                    const row = createFrame("Frame", undefined, parent);
                    const rowGroup = mountLogicalGroup(rowScope, list, false);
                    row.Hide();
                    rowScope.onDispose(() => row.Hide());
                    row.SetAllPoints(parent);
                    const failure = mountChild(row, tree, rowScope, options, rowGroup, motion, environment);
                    return failure ?? ok({ frame: row, logical: rowGroup });
                },
                order: rows => {
                    orderLogicalRows(list, rows);
                    for (const { frame } of rows) if (!frame.IsShown()) frame.Show();
                },
            });
        }
        case "transition": {
            const child = onlyChild(node);
            return child ? mountChild(parent, child, scope, options, group, node.props, environment, flow)
                : fail("Transition expects exactly one child");
        }
        case "portal":
            return mountPortal(parent, node, scope, options, group, environment);
        case "frame":
            return mountFrame(createFrame("Frame", undefined, parent), parent, node, scope, options, group, motion, environment, false, flow);
        case "scrollview": {
            const scroll = mountScrollView(parent, scope, node.props, options?.scrollArea);
            const paint = createNativePaintState(node.props.style);
            const failure = placeFrame(scroll.frame, parent, node.props, scope, motion, false, flow, paint)
                ?? scroll.failure ?? bindControlPaint(scroll.frame, paint, scope, options, motion, environment);
            if (failure) return failure;
            const logical = mountViewNode(scope, group, "scrollview", scroll.frame, node.props);
            for (const child of node.children) {
                const failed = mountChild(scroll.content, child, scope, options, logical, undefined, environment);
                if (failed) return failed;
            }
            scroll.notifyVisible();
            return attachRef(scope, node.props.ref, scroll.frame) ?? finishViewNode(scope, logical, node.props.nodeRef);
        }
        case "slot": {
            const widget = options?.slot?.(parent, node.props.name, scope);
            if (!widget) return fail(`No native widget for slot '${node.props.name}'`);
            return place(widget, parent, node.props, scope, motion, flow)
                ?? finishViewNode(scope, mountViewNode(scope, group, "slot", widget, node.props), node.props.nodeRef);
        }
        case "text": {
            const { value, align, font, fontSize, heading, style } = node.props;
            const color = node.props.color ?? style?.color;
            const order = style?.zIndex;
            const text = parent.CreateFontString(undefined, "OVERLAY", font ?? "GameFontNormal",
                order === undefined || !Number.isInteger(order) ? undefined : drawOrder(order));
            const measure = node.props.anchor === undefined ? flow?.textMeasure(text) : undefined;
            const minimum = measure === undefined ? undefined : () => reveal(text.CanWordWrap()) === true ? 0 : undefined;
            const paint = createNativePaintState(style);
            const placed = place(text, parent, node.props, scope, motion, flow, measure, minimum, paint);
            if (placed) return placed;
            const logical = mountViewNode(scope, group, "text", text, node.props);
            options?.text?.(text, node.props, scope);
            if (align) text.SetJustifyH(align);
            const size = fontSize ?? style?.fontSize ?? (heading === undefined ? undefined : headingSizes[heading - 1]);
            return (size === undefined ? undefined : bind(scope, size, next => {
                if (isSecret(next) || !Number.isFinite(next) || next <= 0) return;
                if (options?.fontSize) options.fontSize(text, next);
                else text.SetTextHeight(next);
                if (measure !== undefined) flow?.enqueue();
            })) ?? (color === undefined || paint?.usesColor === true ? undefined : bindColor(scope, color, environment, next => {
                const channels = hexToRGB(next);
                if (channels) text.SetTextColor(channels[0], channels[1], channels[2], 1);
            })) ?? (paint === undefined ? undefined : bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion },
                { parent, anchor: text }, { base: color, read: () => text.GetTextColor(), write: (r, g, b, a) => text.SetTextColor(r, g, b, a) }))
                ?? bind(scope, value, next => {
                text.SetText(next);
                if (measure !== undefined) flow?.enqueue();
            }) ?? attachRef(scope, node.props.ref, text) ?? bindRegionEvents(parent, text, node.props, scope, options, logical, paint)
                ?? finishViewNode(scope, logical, node.props.nodeRef);
        }
        case "image": {
            const { src, width, height, style } = node.props;
            const automatic = flow !== undefined && node.props.anchor === undefined;
            const dimensions = automatic ? undefined : manualImageSize(scope, src, width ?? style?.width, height ?? style?.height);
            if (dimensions?.ok === false) return dimensions;
            const order = style?.zIndex;
            const texture = order === undefined || !Number.isInteger(order)
                ? parent.CreateTexture(undefined, "ARTWORK")
                : parent.CreateTexture(undefined, "OVERLAY", undefined, drawOrder(order));
            texture.SetTexture(src.path);
            texture.SetTexCoord(0, src.uMax ?? 1, 0, src.vMax ?? 1);
            const paint = createNativePaintState(style);
            const placed = place(texture, parent, dimensions ? { ...node.props, ...dimensions.value } : node.props, scope, motion, flow,
                automatic ? width => {
                    const natural = imageSize(src, width);
                    return { width: natural.width ?? 0, height: natural.height ?? 0 };
                } : undefined, undefined, paint);
            if (placed) return placed;
            const logical = mountViewNode(scope, group, "image", texture, node.props);
            options?.image?.(texture, parent, node.props);
            return (paint === undefined ? undefined : bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion },
                { parent, anchor: texture }, { read: () => texture.GetVertexColor(), write: (r, g, b, a) => texture.SetVertexColor(r, g, b, a) }))
                ?? attachRef(scope, node.props.ref, texture) ?? bindRegionEvents(parent, texture, node.props, scope, options, logical, paint)
                ?? finishViewNode(scope, logical, node.props.nodeRef);
        }
        case "statusbar": {
            const bar = createFrame("StatusBar", undefined, parent);
            scope.onDispose(() => bar.Hide());
            bar.SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar");
            const paint = createNativePaintState(node.props.style);
            const placed = placeFrame(bar, parent, node.props, scope, motion, false, flow, paint);
            if (placed) return placed;
            const logical = mountViewNode(scope, group, "statusbar", bar, node.props);
            options?.statusbar?.(bar, node.props, scope);
            return bindStatusBar(scope, bar, node.props) ?? (paint === undefined ? undefined
                : bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion }, { parent: bar, anchor: bar },
                    { read: () => bar.GetStatusBarColor(), write: (r, g, b, a) => bar.SetStatusBarColor(r, g, b, a) }))
                ?? attachRef(scope, node.props.ref, bar)
                ?? bindElementEvents(bar, node.props, scope, options.newEventScope, options.elementEvents, undefined, false, logical, paint)
                ?? finishViewNode(scope, logical, node.props.nodeRef);
        }
        case "button": {
            const { value, unstyled, disabled, checked } = node.props;
            const plain = unstyled === true;
            const factory = plain ? undefined : options?.createButton;
            const created = factory === undefined ? undefined : protect(() => factory(parent, node.props, scope));
            if (created?.ok === false) return created;
            const custom = created?.value;
            const button = custom ?? createFrame("Button", undefined, parent, plain ? undefined : "UIPanelButtonTemplate");
            const paint = createNativePaintState(node.props.style);
            const failure = placeFrame(button, parent, node.props, scope, motion, false, flow, paint)
                ?? (plain ? undefined : bind(scope, value, next => button.SetText(next)))
                ?? (disabled === undefined ? undefined : bind(scope, disabled, next => {
                    if (isSecret(next)) return;
                    button.SetEnabled(!next);
                    paint?.set("disabled", next);
                })) ?? (paint?.needs("checked") !== true || checked === undefined ? undefined : bind(scope, checked, next => {
                    const selected = reveal(next);
                    if (selected !== undefined) paint.set("checked", selected);
                }));
            if (failure) return failure;
            if (disabled === undefined && paint?.needs("disabled") === true) paint.set("disabled", reveal(button.IsEnabled()) === false);
            const logical = mountViewNode(scope, group, "button", button, node.props);
            bindButtonDrag(button, scope, node.props);
            for (const child of node.children) {
                const childFailure = mountChild(button, child, scope, options, logical, undefined, environment);
                if (childFailure) return childFailure;
            }
            const label = paint?.usesColor === true ? button.GetFontString() : undefined;
            return (paint === undefined ? undefined : bindStatePaint(scope, paint,
                { environment, motion, reduceMotion: options.reduceMotion }, { parent: button, anchor: button },
                label === undefined ? undefined : { read: () => label.GetTextColor(), write: (r, g, b, a) => label.SetTextColor(r, g, b, a) }))
                ?? attachRef(scope, node.props.ref, button)
                ?? bindElementEvents(button, node.props, scope, options.newEventScope, options.elementEvents, button, custom !== undefined, logical, paint)
                ?? finishViewNode(scope, logical, node.props.nodeRef);
        }
        case "editbox": {
            const { value, type, placeholder, unstyled, maxLetters, disabled, onChange, onFocus, onBlur, onEnter, onEscape, ref } = node.props;
            const edit = createFrame("EditBox", undefined, parent, unstyled ? undefined : "InputBoxTemplate");
            if (unstyled) edit.SetFontObject(GameFontNormal);
            const paint = createNativePaintState(node.props.style);
            const placed = placeFrame(edit, parent, node.props, scope, motion, false, flow, paint);
            if (placed) return placed;
            edit.SetAutoFocus(false);
            if (type === "password") edit.SetPassword(true);
            if (maxLetters !== undefined) edit.SetMaxLetters(maxLetters);
            const hint = placeholder ? edit.CreateFontString(undefined, "OVERLAY", "GameFontDisableSmall") : undefined;
            if (hint) {
                hint.SetPoint("LEFT", edit, "LEFT", 5, 0);
                hint.SetPoint("RIGHT", edit, "RIGHT", -5, 0);
                hint.SetJustifyH("LEFT");
                hint.SetText(placeholder);
            }
            let enabled = true;
            const bound = bind(scope, value, next => {
                if (isSecret(next)) return;
                if (reveal(edit.GetText()) !== next) edit.SetText(next);
                hint?.SetShown(next === "");
            }) ?? (disabled === undefined ? undefined : bind(scope, disabled, next => {
                if (isSecret(next)) return;
                enabled = !next;
                edit.SetEnabled(enabled);
                paint?.set("disabled", next);
            }));
            if (bound) return bound;
            if (onChange || hint) {
                edit.SetScript("OnTextChanged", (_, userInput) => {
                    if (!userInput || !enabled || !scope.isActive()) return;
                    const text = reveal(edit.GetText());
                    if (text === undefined) return;
                    hint?.SetShown(text === "");
                    onChange?.(text);
                });
            }
            const focusPaint = paint?.needs("focus") === true;
            if (onFocus || focusPaint) edit.SetScript("OnEditFocusGained", () => {
                if (!enabled || !scope.isActive()) return;
                if (focusPaint) paint?.set("focus", true);
                onFocus?.();
            });
            if (onBlur || focusPaint) edit.SetScript("OnEditFocusLost", () => {
                if (!scope.isActive()) return;
                if (focusPaint) paint?.set("focus", false);
                onBlur?.();
            });
            if (onEnter) edit.SetScript("OnEnterPressed", () => {
                if (!enabled || !scope.isActive()) return;
                const text = reveal(edit.GetText());
                if (text !== undefined) onEnter(text);
            });
            if (onEscape) edit.SetScript("OnEscapePressed", () => { if (enabled && scope.isActive()) onEscape(); });
            scope.onDispose(() => {
                edit.SetScript("OnTextChanged", undefined);
                if (onFocus || focusPaint) edit.SetScript("OnEditFocusGained", undefined);
                edit.SetScript("OnEditFocusLost", undefined);
                if (onEnter) edit.SetScript("OnEnterPressed", undefined);
                if (onEscape) edit.SetScript("OnEscapePressed", undefined);
                edit.ClearFocus();
            });
            if (ref) {
                ref({
                    focus: () => {
                        if (!scope.isActive() || !enabled || reveal(edit.IsVisible()) !== true) return false;
                        edit.SetFocus();
                        return true;
                    },
                    blur: () => {
                        if (scope.isActive()) edit.ClearFocus();
                    },
                });
                scope.onDispose(() => ref(undefined));
            }
            options?.input?.(edit, node.props, scope);
            return bindControlPaint(edit, paint, scope, options, motion, environment, paint?.usesColor !== true ? undefined
                : { read: () => edit.GetTextColor(), write: (r, g, b, a) => edit.SetTextColor(r, g, b, a) })
                ?? finishViewNode(scope, mountViewNode(scope, group, "editbox", edit, node.props), node.props.nodeRef);
        }
        case "checkbox": {
            const { checked, disabled, label, onChange } = node.props;
            const check = createFrame("CheckButton", undefined, parent, "UICheckButtonTemplate");
            const caption = check.CreateFontString(undefined, "OVERLAY", "GameFontNormal");
            caption.SetPoint("LEFT", check, "RIGHT", 4, 0);
            caption.SetText(label);
            let current = false;
            const paint = createNativePaintState(node.props.style);
            const failure = placeFrame(check, parent, node.props, scope, motion, false, flow, paint) ?? bind(scope, checked, value => {
                if (isSecret(value)) return;
                current = value;
                check.SetChecked(value);
                paint?.set("checked", value);
            }) ?? bind(scope, disabled ?? false, value => {
                if (isSecret(value)) return;
                const enabled = !value && onChange !== undefined;
                check.SetEnabled(enabled);
                paint?.set("disabled", !enabled);
            });
            if (failure) return failure;
            if (onChange !== undefined) {
                check.SetScript("OnClick", () => {
                    if (!scope.isActive()) return;
                    const next = check.GetChecked();
                    check.SetChecked(current);
                    if (next !== current) onChange(next);
                });
                scope.onDispose(() => check.SetScript("OnClick", undefined));
            }
            return bindControlPaint(check, paint, scope, options, motion, environment, paint?.usesColor !== true ? undefined
                : { read: () => caption.GetTextColor(), write: (r, g, b, a) => caption.SetTextColor(r, g, b, a) })
                ?? finishViewNode(scope, mountViewNode(scope, group, "checkbox", check, node.props), node.props.nodeRef);
        }
        case "range": {
            const { value, disabled, label, min, max, step = 1, onChange } = node.props;
            if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step) || max <= min || step <= 0) {
                return fail("Invalid slider range");
            }
            const slider = createFrame("Slider", undefined, parent, "OptionsSliderTemplate");
            slider.SetOrientation("HORIZONTAL");
            slider.SetMinMaxValues(min, max);
            slider.SetValueStep(step);
            slider.SetObeyStepOnDrag(true);
            const caption = slider.CreateFontString(undefined, "OVERLAY", "GameFontNormal");
            caption.SetPoint("BOTTOM", slider, "TOP", 0, 4);
            caption.SetText(label);
            let current = min;
            const paint = createNativePaintState(node.props.style);
            const failure = placeFrame(slider, parent, node.props, scope, motion, false, flow, paint) ?? bind(scope, value, next => {
                if (isSecret(next) || !Number.isFinite(next)) return;
                slider.SetValue(next, false);
                current = reveal(slider.GetValue()) ?? min;
            }) ?? bind(scope, disabled ?? false, next => {
                if (isSecret(next)) return;
                const enabled = !next && onChange !== undefined;
                slider.SetEnabled(enabled);
                paint?.set("disabled", !enabled);
            });
            if (failure) return failure;
            if (onChange !== undefined) {
                slider.SetScript("OnValueChanged", (_, raw, userInput) => {
                    if (!userInput || !scope.isActive()) return;
                    const next = reveal(raw);
                    if (next === undefined || next === current) return;
                    slider.SetValue(current, false);
                    onChange(next);
                });
                scope.onDispose(() => slider.SetScript("OnValueChanged", undefined));
            }
            return bindControlPaint(slider, paint, scope, options, motion, environment, paint?.usesColor !== true ? undefined
                : { read: () => caption.GetTextColor(), write: (r, g, b, a) => caption.SetTextColor(r, g, b, a) })
                ?? finishViewNode(scope, mountViewNode(scope, group, "range", slider, node.props), node.props.nodeRef);
        }
        case "listbox": {
            const { value, disabled, label, items = [], placeholder = label, onChange } = node.props;
            const dropdown = createFrame("DropdownButton", undefined, parent, "WowStyle1DropdownTemplate");
            let current: string | undefined;
            const paint = createNativePaintState(node.props.style);
            const failure = placeFrame(dropdown, parent, node.props, scope, motion, false, flow, paint)
                ?? bind(scope, disabled ?? false, next => {
                    if (isSecret(next)) return;
                    const enabled = !next && onChange !== undefined;
                    dropdown.SetEnabled(enabled);
                    paint?.set("disabled", !enabled);
                });
            if (failure) return failure;
            dropdown.SetupMenu((_, menu) => {
                for (const { key, label } of items) menu.CreateRadio(label, () => current === key, () => {
                    if (scope.isActive() && dropdown.IsEnabled() && current !== key) onChange?.(key);
                });
            });
            scope.onDispose(() => dropdown.SetupMenu(() => {}));
            return bind(scope, value, next => {
                if (isSecret(next)) return;
                current = next;
                dropdown.SetDefaultText(items.find(item => item.key === next)?.label ?? placeholder);
                dropdown.GenerateMenu();
            }) ?? bindControlPaint(dropdown, paint, scope, options, motion, environment)
                ?? finishViewNode(scope, mountViewNode(scope, group, "listbox", dropdown, node.props), node.props.nodeRef);
        }
        default:
            return fail(`Cannot mount '${node.kind}' inside a native frame`);
    }
}

function mountLayoutRows(parent: Frame, node: Element<"keyedList">, scope: RuntimeScope, flow: NativeLayoutGroup,
    options: MountOptions, logical: LogicalGroup, motion?: TransitionOptions, environment?: StyleEnvironment): Failure | undefined {
    const list = { rows: [] as readonly NativeLayoutItem[] };
    flow.children.push(list);
    scope.onDispose(() => {
        const index = flow.children.indexOf(list);
        if (index >= 0) flow.children.splice(index, 1);
        flow.enqueue();
    });
    return node.props.mount(scope, {
        mount: (tree, rowScope) => {
            const frame = createFrame("Frame", undefined, parent);
            const style = "style" in tree.props ? tree.props.style : undefined;
            const gridColumn = style && "gridColumn" in style ? style.gridColumn : undefined;
            const item = attachLayoutItem(flow, frame, parent, { style: { display: "flex", flexDirection: "column", gridColumn } },
                rowScope, true, undefined, true);
            if (!item.ok) return item;
            const row = mountLogicalGroup(rowScope, logical, false);
            const failure = mountChild(frame, tree, rowScope, options, row, motion, environment, item.value.group);
            return failure ?? ok({ item: item.value, logical: row });
        },
        order: rows => {
            orderLogicalRows(logical, rows);
            list.rows = rows.map(row => row.item);
            flow.enqueue();
        },
    });
}

function manualImageSize(scope: RuntimeScope, src: Element<"image">["props"]["src"],
    width: Binding<number | "auto"> | undefined,
    height: Binding<number | "auto"> | undefined) {
    const size = bindImageSize(scope, src, width, height);
    const w = positiveImageDimension(scope, size.width);
    if (!w.ok) return w;
    const h = positiveImageDimension(scope, size.height);
    return h.ok ? ok({ width: w.value, height: h.value }) : h;
}

function manualBindings(scope: RuntimeScope) {
    const effects = new Set<Job>();
    const bindingScope: RuntimeScope = {
        ...scope,
        watchEffect(effect) {
            const first = scope.protect(effect);
            if (!first.ok) return first;
            if (first.value) return first.value;
            effects.add(effect);
            return ok(() => { effects.delete(effect); });
        },
    };
    scope.onDispose(() => effects.clear());

    function flush() {
        if (!scope.isActive()) return ok(undefined);
        const result = scope.protect(() => {
            for (const effect of effects) {
                const failure = effect();
                if (failure) return failure;
            }
        });
        return result.ok ? result.value ?? ok(undefined) : result;
    }

    return { scope: bindingScope, flush };
}

function readRootLayer(layer: NativeRootLayer): Result<NativeRootLayer> {
    const checked = protect(() => {
        if (isSecret(layer) || typeof layer !== "object" || layer === null) return fail("Native root layer is unreadable");
        const strata = reveal(layer.strata);
        if (typeof strata !== "string" || !frameStrata.includes(strata)) return fail("Invalid native root strata");
        const level = layer.level;
        if (isSecret(level) || (level !== undefined && (!Number.isInteger(level) || level < 0 || level > maximumFrameLevel))) {
            return fail("Native root level must be an integer between 0 and " + maximumFrameLevel);
        }
        return ok({ strata, level });
    });
    return checked.ok ? checked.value : checked;
}

type LayerRegion = Pick<Frame, "IsForbidden" | "IsProtected">;

function accessibleLayerRegion(region: FrameParent): region is FrameParent & LayerRegion {
    const readable = reveal(region) as Partial<LayerRegion> | undefined;
    return readable !== undefined && typeof readable.IsForbidden === "function" && typeof readable.IsProtected === "function"
        && canAccessRegion(readable as LayerRegion);
}

function unprotected(region: LayerRegion): boolean {
    const [state] = region.IsProtected();
    return reveal(state) === false;
}

function createRootFrame(parent: FrameParent, scope: RuntimeScope): Frame {
    const frame = createFrame("Frame", undefined, parent);
    scope.onDispose(() => frame.Hide());
    return frame;
}

function createLayeredRoot(parent: FrameParent, scope: RuntimeScope, { strata, level }: NativeRootLayer): Result<Frame> {
    const created = protect(() => {
        if (!accessibleLayerRegion(parent)) return fail("Native root parent is inaccessible");
        const inCombat = reveal(api.InCombatLockdown());
        if (typeof inCombat !== "boolean") return fail("Combat lockdown is unreadable");
        if (inCombat && !unprotected(parent)) return fail("Cannot layer a native root under a protected parent in combat");

        const frame = createRootFrame(parent, scope);
        if (!accessibleLayerRegion(frame)) return fail("Native root frame is inaccessible");
        if (inCombat && !unprotected(frame)) return fail("Cannot layer a protected native root in combat");

        frame.SetFrameStrata(strata);
        if (reveal(frame.GetFrameStrata()) !== strata) return fail("The client did not confirm the native root strata");
        if (level !== undefined) {
            frame.SetFrameLevel(level);
            if (reveal(frame.GetFrameLevel()) !== level) return fail("The client did not confirm the native root level");
        }
        return ok(frame);
    });
    return created.ok ? created.value : created;
}

/** Build one WoW frame tree and bind reactive props for its mounted lifetime. */
export function mountNative(parent: FrameParent, runtime: Runtime, render: (this: void, scope: RuntimeScope) => UIElement,
    options?: NativeViewOptions) {
    const requestedLayer = options?.rootLayer;
    const checkedLayer = requestedLayer === undefined ? undefined : readRootLayer(requestedLayer);
    if (checkedLayer?.ok === false) return checkedLayer;
    const layer = checkedLayer?.value;
    const scope = runtime.scope();
    const manual = options?.bindings === "manual" ? manualBindings(scope) : undefined;
    const result = withReactiveScope(scope, () => {
        let tree = render(scope);
        let motion: TransitionOptions | undefined;
        while (tree.kind === "transition" || tree.kind === "fragment") {
            if (tree.kind === "transition") motion = tree.props;
            const child = tree.children.length === 1 ? tree.children[0] : undefined;
            if (!child) return fail("A native view must return one root frame");
            tree = child;
        }
        if (tree.kind !== "frame") return fail("A native view must return a frame");
        let frame: Frame;
        if (layer === undefined) {
            frame = createRootFrame(parent, scope);
        } else {
            const created = createLayeredRoot(parent, scope, layer);
            if (!created.ok) return created;
            frame = created.value;
        }
        const theme = extendStyleEnvironment(extendStyleEnvironment(undefined, options?.theme, isSecret), tree.props.cssVars, isSecret);
        const mountedOptions = { ...options, newEventScope: () => runtime.scope() };
        const owner = manual?.scope ?? scope;
        const failure = mountFrame(frame, parent, tree, owner, mountedOptions, { scope: owner }, motion, theme,
            layer?.level !== undefined);
        if (failure) return failure;
        return ok({ frame, dispose: scope.dispose, flushBindings: manual?.flush });
    });
    const mounted = result.ok ? result.value : result;
    if (!mounted.ok) protect(scope.dispose);
    return mounted;
}
