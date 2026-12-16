import type { Anchor, Binding, Cancel, CooldownValue, Element, NativeCooldown, Job, NativeStyle, ReadonlyRef, Runtime, RuntimeScope, StyleClass, TransitionOptions, UIElement } from "../src";
import { scopeWith } from "../src/runtime";
import { devBuild } from "../src/dev-build";
import { bindingJob, snapshotBinding, type BindingState } from "../src/reactivity";
import { bindValue, isBindingRef } from "../src/bindings";
import type { LayoutLength } from "../src/layout-length";
import type { TextureCoordinates } from "../src/elements";
import type { CssTokenRecipe } from "../src/css-v1";
import { bindImageSize, imageSize, positiveImageDimension, type ImageSizeLimits } from "../src/images";
import { attachMediaReads, markMediaReads, type MediaRead } from "../src/media-query";
import { ownedArray, ownedMap, ownedSet, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord, type OwnedSet } from "../src/owned-collections";
import { derived, ref, runUntracked } from "../src/reactivity";
import { withReactiveScope } from "../src/reactive-scope";
import { fail, ok, type Failure, type Result } from "../src/result";
import { resolveStyleClasses } from "../src/style-classes";
import type { StateStyleVariant, StyleState } from "../src/style-states";
import { extendStyleEnvironment, resolveStyleValue, styleValue, type StyleEnvironment, type StyleVariables } from "../src/style-variables";
import { createFrame, type FontString, type FrameMap, type FrameParent, type StatusBar, type Texture } from "./frames";
import { canAccessRegion } from "./frame-access";
import { bindAbsolutePosition, placeAbsoluteArtwork, type NativeEndTarget, type NativeStartTarget, type NativeTextEndTarget } from "./absolute-position";
import { createAuraFollowerFrame } from "./aura-follower";
import { bindBorrowedSlot, type BorrowedSlot } from "./borrowed-slot";
import { needsMedia, prepareCssStyle, type CssContainer, type ReadCssStyle } from "./css-style";
import { bindCssSizes, mayUsePercentage } from "./css-size";
import { readCssColor } from "./css-color";

import { mountImageMask } from "./css-image-mask";
import { bindEditTextAlign, bindTextColor, bindTextTypography, createTextContent, inheritTextStyle, type NativeTextHost, type NativeTextStyle } from "./css-text";
import { hasCssSurface, includeCssBorderPadding, mountCssContent, mountCssSurface } from "./css-box";
import { mountDecorations } from "./css-decorations";
import { coordinates, fitStandalone, imageFit } from "./css-image-fit";
import type { CssSurfaceOptions } from "./css-surfaces";
import { prepareDropdownArt } from "./dropdown-art";
import { frameStrata, maximumFrameLevel, type FrameStrata } from "./frame-layer";
import type { HostedButton } from "./button-root";
import { addonManifest } from "./addon-manifest";
import { mountImageLayers } from "./image-layers";
import { mountScrollView, type ScrollArea, type ScrollViewHost } from "./scroll-view";
import { bindButtonDrag } from "./button-drag";
import { readNativeCooldown } from "./cooldown-duration";
import { bindActionVisibility, bindButtonMove, bindSecureAction, bindSecureActionSlot, bindSecureClickTarget, bindSecureMacro, listenForDrop, unlockedActionSlot } from "./action-button";
import { bindSecureUnit, secureUnitTemplate } from "./unit-button";
import { bindStatusBar } from "./status-bar";
import { bindElementEvents, hasElementInput, type NativeElementEventHost } from "./element-events";
import { api, isSecret, reveal } from "./native";
import { bindStockButton } from "./native-button";
import { hookScript, hookSecureMethod } from "./native-hooks";
import { luaString } from "./lua-string";
import { rawField } from "./lua-table";
import { observeContainer, type NativeMediaOptions } from "./media-query";
import { mountRangeArt } from "./range-art";
import { protect } from "./protect";
import { initialLayoutQueue, stageInitialRows, stageInitialView, type InitialViewStages } from "./initial-view";
import { cssMotion } from "./css-motion";
import { attachLayoutItem, isAbsoluteFill, markRelativeLayout, mountLayoutRoot, NativeLayoutItem, readLayoutValue, type NativeLayoutDiagnostics, type NativeLayoutGroup, type StageInitialLayout } from "./layout-view";
import { attachViewRef, finishViewNode, mountLogicalGroup, mountViewNode, orderLogicalRows, type LogicalGroup, type LogicalNode } from "./view-nodes";
import { bindStatePaint, createNativePaintState, type ButtonPaintTiming, type NativeButtonPaintMotion, type NativePaintState,
    type NativeStateColor, type TextColorStateChange } from "./state-paint";
import { isIntrinsicWidth, type FlexNode } from "../src/flex-layout";

type Frame = FrameMap["Frame"];
declare const GameFontNormal: Parameters<FrameMap["EditBox"]["SetFontObject"]>[0];
declare function rawequal(this: void, left: unknown, right: unknown): boolean;
type Region = Pick<FontString, "ClearAllPoints" | "SetWidth" | "SetHeight" | "SetSize" | "SetPoint" | "SetShown" | "IsShown"
    | "SetAlpha" | "GetSize" | "IsForbidden" | "GetObjectType">;
type LayoutParent = NativeLayoutGroup | NativeLayoutItem;
/** Layout props shared by every native element. Each kind keeps its own typed `ref`. */
type Layout = Pick<Element<"frame">["props"], "width" | "height" | "fullWidth" | "anchor" | "shown" | "opacity" | "style" | "cssStates"> & {
    unanchored?: boolean;
};
type StatusBarProps = Element<"statusbar">["props"];
type NativeChildren = OwnedArray<UIElement>;
const headingSizes = [24, 20, 18, 16, 14, 12] as const;

declare module "../src/elements" {
    /** Native handles passed to JSX `ref` callbacks in WoW. */
    interface NativeHandles {
        frame: Frame;
        scrollview: ScrollArea;
        image: Texture;
        text: FontString;
        statusbar: StatusBar;
        cooldown: FrameMap["Cooldown"];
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
    if (ref !== undefined) return attachViewRef(scope, ref, () => handle);
}
export interface NativeRootLayer {
    readonly strata: FrameStrata;
    readonly level?: number;
}

interface NativeControlSkinStyle {
    readonly control: StyleClass;
    readonly caption: StyleClass;
    /** Used where the view and the control do not supply a variable. */
    readonly defaultTheme?: StyleVariables
        | ((this: void, parent: Frame, scope: RuntimeScope, flush?: (this: void) => void) => StyleVariables);
}

interface NativeInputSkin extends NativeControlSkinStyle {
    /** Extend this skin to unstyled edit boxes without selecting a native template. */
    readonly unstyled?: true;
    /** Keep a native caption when the authored placeholder is an empty string. */
    readonly emptyCaption?: true;
}

export interface NativeCheckboxSkin extends NativeControlSkinStyle {
    render(this: void, check: FrameMap["CheckButton"], checked: ReadonlyRef<boolean>, flush?: (this: void) => void): UIElement;
}

export interface NativeRangeSkin extends NativeControlSkinStyle {
    /** The native thumb width and height in slider coordinates. */
    readonly thumbSize: number;
    render(this: void): { track: UIElement; fill: UIElement; thumb: UIElement };
}

type NativeRangeArtOptions = Pick<NativeViewOptions, "bindings" | "image" | "theme">;

export interface NativeListboxSkin extends NativeControlSkinStyle {
    render(this: void): UIElement;
}

export interface NativeViewOptions extends NativeTextHost, ScrollViewHost {
    bindings?: "manual";
    /** @internal Keep combat-updating views within their owned, unprotected subtree. */
    unprotectedOnly?: true;
    /** Capture the manual bindings of matching text regions for a targeted flush. Full view flushes still include them. */
    manualTextBindings?: {
        readonly part: string;
        capture(this: void, flush: (this: void) => void): void;
    };
    /** Observe successful layout passes and the native geometry and visibility writes they commit. */
    layoutDiagnostics?: NativeLayoutDiagnostics;
    /** Names the view in the label of its layout jobs, such as `Native layout nameplatesHud view 1`. */
    layoutLabel?: string;
    /** Complete the newly mounted tree's first CSS layout before returning. Later updates use the frame budget. */
    initialLayout?: "sync";
    /** @internal Notify the hidden window host after native children and first layout finish. */
    completeStagedMount?(this: void, failure?: Failure): void | Failure;
    /** Mount only text and textures on a borrowed frame. Native-owned regions stay with their parent on disposal. */
    /** Native-owned artwork survives binding disposal and may include passive overlays and cooldowns. */
    regionsOnly?: boolean | "native-owned";
    /**
     * Apply a strata and optional absolute frame level to the native root at mount time.
     * An explicit level takes precedence over the root's `style.zIndex`.
     * @example
     * mountNative(parent, runtime, render, { rootLayer: { strata: "DIALOG", level: 40 } });
     */
    rootLayer?: NativeRootLayer;
    /** Create the native frame root with BackdropTemplate and an optional global name. */
    rootBackdrop?: { name?: string };
    /** Scale the native root independently of its logical layout and manual content bindings. */
    rootScale?: Binding<number>;
    /** Leave root placement to the host when the view declares neither an anchor nor absolute position. */
    unanchoredRoot?: boolean;
    theme?: StyleVariables;
    elementEvents?: NativeElementEventHost;
    portalRoot?: Frame;
    rounded?: CssSurfaceOptions["rounded"];
    media?: NativeMediaOptions;
    /**
     * Create a native button with host-owned art and a native FontString for its label.
     * Return undefined to use the stock template. The renderer skips this factory for unstyled buttons.
     */
    createButton?(this: void, parent: Frame, props: Element<"button">["props"], scope: RuntimeScope): FrameMap["Button"] | undefined;
    frame?(this: void, frame: Frame, props: Element<"frame">["props"], scope: RuntimeScope): void;
    text?(this: void, text: FontString, props: Element<"text">["props"], scope: RuntimeScope): void;
    /** Let stretched, centered CSS text start at the right edge of a live native target. */
    textStartAfter?(this: void, parent: Frame, props: Element<"text">["props"]): ReadonlyRef<Frame | undefined> | undefined;
    /** While a target is present, let centered absolute text end at the left edge of that FontString. */
    textEndBefore?(this: void, parent: Frame, props: Element<"text">["props"]): NativeTextEndTarget | undefined;
    /** Let a centered absolute frame's single right anchor follow a FontString's left edge. */
    frameEndBefore?(this: void, parent: FrameParent, props: Element<"frame">["props"]): NativeTextEndTarget | undefined;
    buttonStartAfter?(this: void, parent: Frame, props: Element<"button">["props"]): ReadonlyRef<Frame | undefined> | undefined;
    /** Duration in seconds for native text inheriting an interactive button's CSS color. Zero paints immediately. */
    inheritedTextColorDuration?(this: void, change: TextColorStateChange): number;
    /** Set scoped color timing for a button's CSS surface and foreground. Increment repaint to finish its current colors. */
    buttonPaintMotion?(this: void, button: FrameMap["Button"], props: Element<"button">["props"]): NativeButtonPaintMotion | undefined;
    /** Observe a native Button's changed CSS input flag. Return true to flush changed manual bindings. */
    buttonPaintStateChanged?(this: void, button: FrameMap["Button"], state: Parameters<NativePaintState["set"]>[0],
        active: boolean): boolean | void;
    statusbar?(this: void, bar: StatusBar, props: StatusBarProps, scope: RuntimeScope): void;
    image?(this: void, texture: Texture, parent: Frame, props: Element<"image">["props"]): void;
    /** Style a native edit box; `hint` is its placeholder FontString when the element has one. */
    input?(this: void, edit: FrameMap["EditBox"], props: Element<"editbox">["props"], scope: RuntimeScope, hint?: FontString): void;
    /** Supply default CSS for an edit box and its placeholder. Unstyled boxes keep their own surface and insets. */
    inputSkin?: NativeInputSkin;
    /** Style a native check button and its caption with host-owned art. State textures follow `SetChecked`/`SetEnabled`. */
    checkbox?(this: void, check: FrameMap["CheckButton"], caption: FontString, props: Element<"checkbox">["props"], scope: RuntimeScope): void;
    /** Supply decorative children and CSS for a native check button with the usual native input. */
    checkboxSkin?: NativeCheckboxSkin;
    /** Style a native slider and its caption with host-owned art. The stock template remains when this is omitted. */
    range?(this: void, slider: FrameMap["Slider"], caption: FontString, props: Element<"range">["props"], scope: RuntimeScope): void;
    /** Supply a native slider's track, variable fill and thumb decoration. Input and thumb movement stay native. */
    rangeSkin?: NativeRangeSkin;
    /** Style a native dropdown button with host-owned art. Its label stays the template's `Text`; the menu stays Blizzard's. */
    listbox?(this: void, dropdown: FrameMap["DropdownButton"], props: Element<"listbox">["props"], scope: RuntimeScope): void;
    /** Supply CSS and decoration for a native dropdown without changing menu behavior. */
    listboxSkin?: NativeListboxSkin;
    slot?(this: void, parent: Frame, name: string, scope: RuntimeScope): Frame | FontString | undefined;
    /** Supply caller-owned frames for absolute positioning. Placement-only requests keep visibility with the caller and can bind a single right inset. */
    borrowedSlot?(this: void, parent: Frame, name: string): BorrowedSlot | undefined;
    /**
     * Lay the view out as CSS does. A frame without `display` is a block: its children stack, fill its width and size
     * it. Text is inline and controls are inline-block: runs of them share wrapping lines. Every element without
     * `anchor` or `position: absolute` takes part in its parent's flow, with padding, margins and percent sizes.
     * `anchor` stays the explicit native escape hatch and leaves the flow. Without this option only display flex and
     * grid lay children out, and a child without an anchor is centered on its parent.
     */
    cssFlow?: boolean;
}

type MountOptions = NativeViewOptions & {
    skipArtworkNodes?: true;
    passiveStockArtwork?: true;
    newEventScope(this: void): RuntimeScope;
    manualControl?(this: void, owner: RuntimeScope, nested: boolean): ManualControlBindings | undefined;
    mediaContainer?: Frame;
    cssContainer?: CssContainer;
    cssParts?: NativeStyle["parts"];
    stageInitialLayout?: StageInitialLayout;
    initialStages?: InitialViewStages;
};

interface ManualControlBindings {
    scope: RuntimeScope;
    flush(this: void): void;
}

function interactiveControlPaint(paint: NativePaintState | undefined, flush?: ManualControlBindings["flush"],
    onChange?: (this: void, state: Parameters<NativePaintState["set"]>[0], active: boolean) => boolean | void) {
    if (paint === undefined || (flush === undefined && onChange === undefined)) return paint;
    return {
        needs: paint.needs,
        set(this: void, state: Parameters<NativePaintState["set"]>[0], active: boolean) {
            const previous = paint.current();
            const changed = onChange !== undefined && paint.needs(state) && paint.isActive(state) !== active;
            paint.set(state, active);
            const bindingsChanged = changed && onChange?.(state, active) === true;
            if (paint.current() !== previous || bindingsChanged) flush?.();
        },
    };
}

function childMountOptions(options: MountOptions, frame: Frame, owner: RuntimeScope, style?: NativeStyle, media = false): MountOptions {
    const scoped = style?.containerType === "inline-size";
    if (!scoped && !style?.parts && (!media || options.media === undefined)) return options;
    const next = { ...options as OwnedRecord<MountOptions> };
    if (style?.parts) next.cssParts = style.parts;
    if (scoped) next.cssContainer = { name: style.containerName, parent: options.cssContainer, frame, owner };
    if (media) next.mediaContainer = frame;
    return next;
}

function bindViewMedia(node: UIElement, scope: RuntimeScope, options: MountOptions) {
    if (options.media === undefined) return fail("Media queries require a breakpoint table in the native view options");
    const result = observeContainer(options.media, options.mediaContainer, scope, options.newEventScope);
    const reads = node.mediaReads;
    if (result.ok && reads !== undefined) for (const read of reads as OwnedReadonlyArray<MediaRead>) read(result.value, scope);
    return result;
}

const sameReadable = (previous: unknown, current: unknown) => !isSecret(previous) && !isSecret(current) && previous === current;

function bind<T extends string | boolean | LayoutLength | Anchor | undefined>(scope: RuntimeScope, value: Binding<T>,
    apply: (this: void, value: T) => void, validate?: (this: void, value: T) => Failure | undefined) {
    return bindValue(scope, value, apply, sameReadable, validate);
}

/** Bind through a shared apply function that receives its native object as the target: no closure per element. */
function bindOn<T extends string | boolean | LayoutLength | Anchor | undefined, Target>(scope: RuntimeScope, value: Binding<T>,
    target: Target, apply: (this: void, value: T, target: Target) => void, validate?: (this: void, value: T) => Failure | undefined) {
    return bindValue(scope, value, apply, sameReadable, validate, target);
}

function applyWidth(this: void, value: unknown, region: Region) {
    if (typeof value === "number") region.SetWidth(value);
}

function applyHeight(this: void, value: unknown, region: Region) {
    if (typeof value === "number") region.SetHeight(value);
}

function applySquareSize(this: void, value: unknown, region: Region) {
    if (typeof value !== "number") return;
    if (!isSecret(value) && Number.isFinite(value) && value >= 0) region.SetSize(value, value);
    else {
        region.SetWidth(value);
        region.SetHeight(value);
    }
}

function applyRegionShown(this: void, shown: boolean, region: Region) {
    region.SetShown(shown);
}

function applyText(this: void, next: string, text: FontString) {
    text.SetText(next);
}

function applyTextureRotation(this: void, value: number, texture: Texture) {
    if (typeof texture.SetRotation === "function") texture.SetRotation(value);
}

function applyTextureCoordinates(this: void, value: TextureCoordinates, texture: Texture) {
    texture.SetTexCoord(value[0], value[1], value[2], value[3]);
}

function applyTextureSource(this: void, value: string | number | undefined, texture: Texture) {
    if (isSecret(value)) return;
    texture.SetTexture(value);
}

function applyDesaturated(this: void, value: boolean, texture: Texture) {
    texture.SetDesaturated(value);
}

function validateNativeText(this: void, next: unknown): Failure | undefined {
    return isSecret(next) || typeof next === "string" ? undefined : fail("Native text requires a string value");
}

/** Apply a readable, positive scale to an existing native frame. */
export function applyFrameScale(this: void, frame: Frame, value: number): void {
    const scale = reveal(value);
    if (scale !== undefined && Number.isFinite(scale) && scale > 0) frame.SetScale(scale);
}

function bindFrameScale(frame: Frame, scope: RuntimeScope, value: Binding<number> | undefined): Failure | undefined {
    if (value === undefined) return;
    return bind(scope, value, next => applyFrameScale(frame, next));
}

function bindEditInsets(edit: FrameMap["EditBox"], padding: NativeStyle["padding"], scope: RuntimeScope, hint?: FontString): Failure | undefined {
    function placeHint(left: number, right: number, top: number, bottom: number) {
        if (hint === undefined) return;
        hint.ClearAllPoints();
        hint.SetPoint("TOPLEFT", edit, "TOPLEFT", left, -top);
        hint.SetPoint("BOTTOMRIGHT", edit, "BOTTOMRIGHT", -right, bottom);
    }
    if (hint !== undefined) {
        const [left, right, top, bottom] = edit.GetTextInsets();
        placeHint(left, right, top, bottom);
    }
    if (padding === undefined) return;
    type Insets = readonly [number, number, number, number];
    let original: Insets | undefined;
    let previous: Insets | undefined;
    const observed = scope.watchEffect(() => {
        const read = readLayoutValue(padding);
        if (!read.ok) return read;
        const value = read.value;
        if (value === undefined) {
            if (original === undefined) return;
            edit.SetTextInsets(...original);
            placeHint(...original);
            original = undefined;
            previous = undefined;
            return;
        }
        const [top, right = top, bottom = top, left = right] = typeof value === "number" ? [value] : value;
        const insets = [left, right, top, bottom] as const;
        if (insets.some(amount => isSecret(amount) || !Number.isFinite(amount) || amount < 0)) return fail("Invalid edit box padding");
        const applied = previous;
        if (applied !== undefined && insets.every((amount, index) => amount === applied[index])) return;
        if (original === undefined) {
            const [nativeLeft, nativeRight, nativeTop, nativeBottom] = edit.GetTextInsets();
            original = [nativeLeft, nativeRight, nativeTop, nativeBottom];
        }
        edit.SetTextInsets(left, right, top, bottom);
        placeHint(left, right, top, bottom);
        previous = insets;
    });
    return observed.ok ? undefined : observed;
}

function drawOrder(order: number): number {
    return Math.max(-8, Math.min(7, order));
}

function placeFrame(frame: Region & Pick<Frame, "SetFrameLevel">, parent: FrameParent, props: Layout,
    scope: RuntimeScope, motion?: TransitionOptions, skipStyleLevel = false, flex?: LayoutParent, paint?: NativePaintState,
    startAfter?: NativeStartTarget, endBefore?: NativeEndTarget, nativeArtwork?: boolean, paintReady?: ReadonlyRef<boolean>) {
    const order = skipStyleLevel ? undefined : props.style?.zIndex;
    if (order !== undefined && Number.isInteger(order)) {
        const owner = parent as FrameParent & Partial<Pick<Frame, "GetFrameLevel">>;
        const level = reveal(owner.GetFrameLevel?.());
        if (level !== undefined) frame.SetFrameLevel(Math.max(0, Math.min(maximumFrameLevel, level + 1 + order)));
    }
    return place(frame, parent, props, scope, motion, flex, undefined, undefined, paint, undefined, startAfter, endBefore, nativeArtwork, paintReady);
}

function bindNativeSize(region: Region, scope: RuntimeScope, width: NativeStyle["width"], height: NativeStyle["width"],
    combine: boolean, afterWidth?: (this: void, width: number) => void): Failure | undefined {
    if (combine && afterWidth === undefined && typeof region.SetSize === "function") {
        if (typeof width === "number" && typeof height === "number" && !isSecret(width) && !isSecret(height)
            && Number.isFinite(width) && Number.isFinite(height) && width >= 0 && height >= 0) {
            region.SetSize(width, height);
            return;
        }
        if (typeof width === "object" && !isSecret(width) && !isSecret(height) && rawequal(width, height)) {
            return bindOn(scope, width, region, applySquareSize);
        }
    }
    const widthFailure = width === undefined ? undefined : afterWidth === undefined ? bindOn(scope, width, region, applyWidth)
        : bind(scope, width, value => {
            if (typeof value !== "number") return;
            region.SetWidth(value);
            const plain = reveal(value);
            if (plain !== undefined) afterWidth(plain);
        });
    return widthFailure ?? (height === undefined ? undefined : bindOn(scope, height, region, applyHeight));
}

function placeNativeArtwork(region: Region, parent: FrameParent, props: Layout): false | Failure | undefined {
    const { anchor, style, shown, fullWidth } = props;
    if (anchor !== undefined || style === undefined || style.position !== "absolute" || style.aspectRatio !== undefined || style.minWidth !== undefined
        || style.maxWidth !== undefined || style.minHeight !== undefined || style.maxHeight !== undefined) return false;
    const opacity = props.opacity ?? style.opacity;
    if (isSecret(opacity) || opacity !== undefined && typeof opacity !== "number"
        || isSecret(shown) || shown !== undefined && typeof shown !== "boolean") return false;
    const width = props.width ?? style.width;
    const height = props.height ?? style.height;
    const placed = placeAbsoluteArtwork(region, parent, style, width, height, fullWidth);
    if (placed !== undefined) return placed;
    if (typeof width === "number" && fullWidth !== true) region.SetWidth(width);
    if (typeof height === "number") region.SetHeight(height);
    if (opacity !== undefined) region.SetAlpha(opacity);
    if (style.display === "none") region.SetShown(false);
    else if (shown !== undefined) region.SetShown(shown);
}

function place(region: Region, parent: FrameParent, props: Layout, scope: RuntimeScope, motion?: TransitionOptions,
    flex?: LayoutParent, measure?: FlexNode["measure"], minContentWidth?: FlexNode["minContentWidth"], paint?: NativePaintState,
    afterWidth?: (this: void, width: number) => void, startAfter?: NativeStartTarget, endBefore?: NativeEndTarget, nativeArtwork?: boolean,
    paintReady?: ReadonlyRef<boolean>) {
    if (props.cssStates && paint) {
        for (const [name, source] of Object.entries(props.cssStates as OwnedRecord<typeof props.cssStates>)) {
            const flag: StyleState = `state(${name})`;
            if (!paint.needs(flag)) continue;
            const failure = bind(scope, source, value => paint.set(flag, reveal(value) === true));
            if (failure) return failure;
        }
    }
    if (props.style?.animation) {
        const failure = cssMotion.playback(scope, region, props.shown, props.style.animation);
        if (failure) return failure;
    }
    if (nativeArtwork === true && motion === undefined && props.style?.transitions === undefined && flex === undefined && paint?.usesOpacity !== true
        && afterWidth === undefined && startAfter === undefined && endBefore === undefined) {
        const placed = placeNativeArtwork(region, parent, props);
        if (placed !== false) return placed;
    }
    const absolute = props.anchor === undefined && props.style?.position === "absolute";
    if (startAfter !== undefined && !absolute) return fail("A native start target requires absolute CSS positioning");
    if (endBefore !== undefined && !absolute) return fail("A native end target requires absolute CSS positioning");
    const attached = flex !== undefined && !(flex instanceof NativeLayoutItem) && props.anchor === undefined && !absolute
        ? attachLayoutItem(flex, region, parent, props, scope, false, measure, false, minContentWidth, afterWidth)
        : undefined;
    if (attached?.ok === false) return attached;
    const item = flex instanceof NativeLayoutItem ? flex : attached?.value;
    let point: Anchor["point"] | undefined;
    let x = 0, y = 0, motionOffset = 0;
    let opacity = 1, motionAlpha = 1;
    let stateOpacity: number | undefined, lastAlpha: number | undefined;
    const style = props.style;
    const widthLimited = style?.minWidth !== undefined || style?.maxWidth !== undefined;
    const stretchAnchors = props.fullWidth === true && (item === undefined || !widthLimited);
    const boundedAbsolute = absolute && (widthLimited
        || style?.minHeight !== undefined || style?.maxHeight !== undefined);
    const dimensions = item === undefined || boundedAbsolute
        ? bindCssSizes(scope, parent, props.width, props.height, style, absolute ? "absolute" : undefined) : undefined;
    if (dimensions?.ok === false) return dimensions;
    const width = dimensions?.value.width ?? props.width ?? props.style?.width;
    const height = dimensions?.value.height ?? props.height ?? props.style?.height;
    const absoluteOffset = absolute && motion !== undefined ? ref(0) : undefined;
    const baseOpacity = props.opacity ?? props.style?.opacity;
    const fade = style?.transitions?.visibility;
    const alpha = style?.transitions?.opacity;
    let paintedOpacity = 1;
    const interpolate = alpha && cssMotion.tween(scope, alpha, value => {
        paintedOpacity = value;
        region.SetAlpha(paintReady?.value === false ? 0 : value * motionAlpha);
    });
    const drawAlpha = paint?.usesOpacity === true || paintReady !== undefined || fade || alpha ? (force = false) => {
        const base = stateOpacity ?? opacity;
        if (interpolate) interpolate(base);
        const next = paintReady?.value === false ? 0 : (interpolate ? paintedOpacity : base) * motionAlpha;
        if (!force && lastAlpha === next) return;
        region.SetAlpha(next);
        lastAlpha = next;
    } : undefined;
    const anchor = (at: Anchor["point"], x: number, y: number) => {
        if (!props.fullWidth) {
            region.SetPoint(at, parent, at, x, y);
            return;
        }
        const left = at.startsWith("TOP") ? "TOPLEFT" : at.startsWith("BOTTOM") ? "BOTTOMLEFT" : "LEFT";
        region.SetPoint(left, parent, left, x, y);
        if (stretchAnchors) {
            const right = at.startsWith("TOP") ? "TOPRIGHT" : at.startsWith("BOTTOM") ? "BOTTOMRIGHT" : "RIGHT";
            region.SetPoint(right, parent, right, x, y);
        }
    };
    const skipAnchor = item?.inFlow || props.unanchored === true && props.anchor === undefined;
    const anchored = absolute && props.style !== undefined ? bindAbsolutePosition(region, parent, scope, props.style, width, height, stretchAnchors,
        absoluteOffset, startAfter, endBefore) : skipAnchor ? undefined : bind(scope, props.anchor ?? { point: "CENTER" }, next => {
        const nextX = next.x ?? 0, nextY = next.y ?? 0;
        if (point === next.point && x === nextX && y === nextY) return;
        if (point !== undefined && point !== next.point) region.ClearAllPoints();
        point = next.point;
        x = nextX;
        y = nextY;
        anchor(point, x, y + motionOffset);
    });
    const layoutFailure = anchored
        ?? (item === undefined ? bindNativeSize(region, scope, props.fullWidth ? undefined : width, height, !absolute, afterWidth) : undefined)
        ?? (baseOpacity !== undefined ? bind(scope, baseOpacity, value => {
            const next = reveal(value);
            if (next === undefined) return;
            opacity = next;
            if (drawAlpha === undefined) region.SetAlpha(opacity * motionAlpha);
            else drawAlpha();
        }) : undefined);
    if (layoutFailure) return layoutFailure;
    if (drawAlpha !== undefined) {
        let previousRepaint: number | undefined;
        const opacityPaint = scope.watchEffect(() => {
            if (paint?.usesOpacity !== true) { drawAlpha(); return; }
            const appearance = paint.evaluate();
            if (!appearance.ok) return appearance;
            const repaint = paint.repaint?.value;
            const force = previousRepaint !== undefined && previousRepaint !== repaint;
            previousRepaint = repaint;
            const next = reveal(appearance.value.opacity);
            stateOpacity = next;
            drawAlpha(force);
        });
        if (!opacityPaint.ok) return opacityPaint;
    }
    if (props.style?.display === "none") {
        region.SetShown(false);
        return;
    }
    if (fade) {
        const start = cssMotion.tween(scope, fade, value => { motionAlpha = value; drawAlpha?.(true); },
            shown => { if (item) item.visibility(shown, true); else region.SetShown(shown); });
        return bind(scope, props.shown ?? true, shown => { const next = reveal(shown); if (next !== undefined) start(next ? 1 : 0); });
    }
    if (!motion) {
        // Without motion a region's visibility is one shared write; a layout item reports its own visibility.
        if (item === undefined && props.shown !== undefined) return bindOn(scope, props.shown, region, applyRegionShown);
        return;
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
    const show = cssMotion.animateVisibility(visibilityTarget, parent, scope, motion, offset => {
        if (absoluteOffset !== undefined) {
            absoluteOffset.value = offset;
            return;
        }
        motionOffset = offset;
        if (!skipAnchor) anchor(point ?? "CENTER", x, y + offset);
    });
    return bind(scope, props.shown ?? true, show);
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
        const channels = readCssColor(value);
        if (channels === undefined) {
            texture.Hide();
            return;
        }
        texture.SetColorTexture(channels[0], channels[1], channels[2], channels[3]);
        texture.Show();
    });
}

function onlyChild(node: Element<"transition">) {
    const children = node.children as NativeChildren;
    return children.length === 1 ? children[0] : undefined;
}

function mountPortal(parent: Frame, node: Element<"portal">, scope: RuntimeScope, options: MountOptions,
    group: LogicalGroup, environment?: StyleEnvironment, typography?: NativeTextStyle): Failure | undefined {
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
    for (const child of node.children as NativeChildren) {
        const failure = mountChild(portal, child, owner, options, branch, undefined, environment, undefined, typography);
        if (failure !== undefined) return failure;
    }
}

function bindRegionEvents(parent: Frame, region: Region, props: Element<"text" | "image" | "texture">["props"],
    scope: RuntimeScope, options: MountOptions, logical: LogicalNode | undefined, paint?: NativePaintState) {
    if (options.passiveStockArtwork === true) return;
    if (!hasElementInput(props) && paint?.needs("hover") !== true && paint?.needs("active") !== true) return;
    if (options.regionsOnly) return fail("Native region mounts do not create input frames");
    const input = createFrame("Frame", undefined, parent);
    input.SetAllPoints(region);
    if (logical !== undefined) logical.hitTarget = input;
    scope.onDispose(() => input.Hide());
    const { shown } = props;
    if (shown !== undefined) {
        const failure = bind(scope, shown, value => input.SetShown(value));
        if (failure) return failure;
    }
    return bindElementEvents(input, props, scope, options.newEventScope, options.elementEvents, undefined, false, logical, paint);
}

function mediaPaint(style: NativeStyle | undefined, field: "color" | "backgroundColor"): style is NativeStyle {
    type Variant = NonNullable<NativeStyle["mediaStyles"]>[number];
    const variants = style?.mediaStyles as OwnedReadonlyArray<Variant> | undefined;
    if (style?.styleTokens !== undefined) {
        for (const recipe of style.styleTokens as OwnedReadonlyArray<CssTokenRecipe>) {
            if ((recipe.path as OwnedReadonlyArray<string | number>)[0] === field) return true;
        }
    }
    if (variants === undefined) return false;
    for (const variant of variants) {
        if (variant.style[field] !== undefined) return true;
        if (field !== "backgroundColor") continue;
        const recipes = variant.style.styleTokens as OwnedReadonlyArray<CssTokenRecipe> | undefined;
        if (recipes === undefined) continue;
        for (const recipe of recipes) {
            if ((recipe.path as OwnedReadonlyArray<string | number>)[0] === field) return true;
        }
    }
    return false;
}



function bindFramePaint(frame: Frame, style: Layout["style"], paint: NativePaintState | undefined, scope: RuntimeScope,
    options: MountOptions, motion?: TransitionOptions, environment?: StyleEnvironment, liveStyle?: ReadCssStyle, color?: NativeStateColor,
    nativeRoundedArt?: true, buttonTiming?: ButtonPaintTiming) {
    if (nativeRoundedArt === true && style === undefined) return fail("Native rounded art requires CSS surface styles");
    if (style && (style.before || style.after || style.boxShadow || style.outline || style.borderImage || style.cornerStroke)) {
        const failure = mountDecorations(scope, frame, style, liveStyle, paint, environment, place);
        if (failure) return failure;
    }
    if (style?.overflow === "hidden") {
        if (typeof frame.SetClipsChildren !== "function") return fail("CSS overflow hidden requires native clipping");
        frame.SetClipsChildren(true);
    }
    if (style !== undefined && (nativeRoundedArt === true || hasCssSurface(style, paint))) {
        const surface = mountCssSurface(scope, frame, style, paint, options.rounded, environment, liveStyle, nativeRoundedArt);
        if (!surface.ok) return surface;
        return bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion, liveStyle, buttonTiming },
            { parent: frame, anchor: frame, base: style, css: surface.value }, color);
    }
    if (liveStyle !== undefined && mediaPaint(style, "backgroundColor")) {
        return bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion, liveStyle, buttonTiming },
            { parent: frame, anchor: frame, base: { backgroundColor: style.backgroundColor ?? "" } }, color);
    }
    if (paint === undefined) return mountBackground(frame, style?.backgroundColor, scope, environment);
    return bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion, liveStyle, buttonTiming },
        { parent: frame, anchor: frame }, color);
}

function bindControlPaint(frame: Frame, style: Layout["style"], paint: NativePaintState | undefined, scope: RuntimeScope, options: MountOptions,
    motion?: TransitionOptions, environment?: StyleEnvironment, liveStyle?: ReadCssStyle, color?: NativeStateColor) {
    const mounted = bindFramePaint(frame, style, paint, scope, options, motion, environment, liveStyle, color);
    if (mounted !== undefined || paint === undefined) return mounted;
    return bindElementEvents(frame, {}, scope, options.newEventScope, options.elementEvents, undefined, true, undefined, paint);
}

function bindRegionPaint(parent: Frame, region: Region, style: Layout["style"], paint: NativePaintState | undefined, scope: RuntimeScope,
    options: MountOptions, motion?: TransitionOptions, environment?: StyleEnvironment, liveStyle?: ReadCssStyle, color?: NativeStateColor) {
    if (options.regionsOnly && (style?.border !== undefined || style?.backgroundColor !== undefined
        || style?.backgroundImage !== undefined || paint?.usesBackgroundColor === true || paint?.usesBackgroundImage === true)) {
        return fail("Native region mounts use region tint for paint, without a separate CSS surface");
    }
    if (style !== undefined && (style.border !== undefined || style.borderRadius !== undefined) && hasCssSurface(style, paint)) {
        const host = createFrame("Frame", undefined, parent);
        host.SetAllPoints(region);
        scope.onDispose(() => host.Hide());
        return bindFramePaint(host, style, paint, scope, options, motion, environment, liveStyle, color);
    }
    if (paint === undefined && style?.backgroundImage === undefined) return;
    return bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion, liveStyle },
        { parent, anchor: region, base: style }, color);
}

type VertexChannel = Parameters<Texture["SetVertexColor"]>[0];

function hasVertexChannel(value: VertexChannel | undefined): value is VertexChannel {
    return isSecret(value) || value !== undefined;
}

function captureImageTint(texture: Texture) {
    // The texture setter accepts the original opaque channels.
    const [red, green, blue, alpha] = texture.GetVertexColor();
    if (!hasVertexChannel(red) || !hasVertexChannel(green) || !hasVertexChannel(blue) || !hasVertexChannel(alpha)) return;
    return () => texture.SetVertexColor(red, green, blue, alpha);
}

function captureStatusBarTint(bar: StatusBar) {
    const [rawRed, rawGreen, rawBlue, rawAlpha] = bar.GetStatusBarColor();
    const red = reveal(rawRed), green = reveal(rawGreen), blue = reveal(rawBlue), alpha = reveal(rawAlpha);
    if (red === undefined || green === undefined || blue === undefined || alpha === undefined) return;
    return () => bar.SetStatusBarColor(red, green, blue, alpha);
}

/** A plain tint's paint state: 0 write, 1 capture, 2 the painted literal, 3 the restore function once captured. */
type PlainTint = [NativeStateColor["write"], (this: void) => (() => void) | undefined, string | undefined,
    ((this: void) => void) | undefined];

function paintPlainTint(this: void, literal: string | undefined, state: PlainTint): void {
    let restore = state[3];
    if (restore !== undefined && literal === state[2]) return;
    let next: ReturnType<typeof readCssColor> = undefined;
    if (literal !== undefined) next = readCssColor(literal);
    if (next === undefined) {
        if (restore !== undefined) restore();
        state[3] = undefined;
        state[2] = undefined;
        return;
    }
    if (restore === undefined) restore = state[1]();
    state[3] = restore;
    if (restore === undefined) return;
    state[0](next[0], next[1], next[2], next[3]);
    state[2] = literal;
}

function readPlainTint(authored: Binding<string>, environment: StyleEnvironment | undefined): Result<string | undefined> | string | undefined {
    const value = styleValue(authored, isSecret);
    if (!value.ok || value.value === undefined) return value;
    const resolved = resolveStyleValue(value.value, environment);
    if (!resolved.ok) return resolved;
    return reveal(resolved.value);
}

// The paint state decides whether a literal changed, so the binding applies on every run.
const paintEveryRun = () => false;

function bindPlainTint(scope: RuntimeScope, authored: Binding<string>, environment: StyleEnvironment | undefined,
    setTint: NativeStateColor["write"], captureTint: (this: void) => (() => void) | undefined): Failure | undefined {
    const state: PlainTint = [setTint, captureTint, undefined, undefined];
    if (typeof authored === "string" && !authored.includes("var(")) {
        paintPlainTint(authored, state);
        return;
    }
    // The getter resolves variables while tracked; the shared paint function runs untracked with the state.
    const source = derived(() => readPlainTint(authored, environment)) as unknown as Binding<string | undefined>;
    return bindValue(scope, source, paintPlainTint, paintEveryRun, undefined, state);
}

function bindNativeTint(scope: RuntimeScope, style: Layout["style"], paint: NativePaintState | undefined, options: MountOptions,
    setTint: NativeStateColor["write"], captureTint: (this: void) => (() => void) | undefined,
    motion?: TransitionOptions, environment?: StyleEnvironment, liveStyle?: ReadCssStyle, inheritedColor?: NativeTextStyle["color"],
    variables?: StyleVariables, buttonTiming?: ButtonPaintTiming, visible?: (this: void) => boolean) {
    const hasColor = inheritedColor !== undefined || style?.color !== undefined || paint?.usesColor === true
        || mediaPaint(style, "color");
    if (!hasColor) return;
    motion ??= style?.transitions?.color;
    const authored = style?.color;
    // Most regions paint one authored color: without states, transitions, inheritance or media rules it needs no
    // paint machinery, only a write, or one effect when the color reads variables.
    if (authored !== undefined && paint?.usesColor !== true && inheritedColor === undefined && motion === undefined
        && buttonTiming === undefined && liveStyle === undefined && !mediaPaint(style, "color")) {
        return bindPlainTint(scope, authored, environment, setTint, captureTint);
    }

    let restoreTint: ((this: void) => void) | undefined;
    return bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion, buttonTiming, visible }, undefined, {
        fallback: () => {
            const current = liveStyle?.() ?? style;
            const authored = current?.color;
            if (inheritedColor === undefined) return ok(authored);
            if (authored === undefined) return inheritedColor();
            let unset = false;
            const value = resolveStyleValue(authored, name => {
                const resolved = environment?.(name) ?? ok(undefined);
                if (resolved.ok && resolved.value === undefined && variables?.[name] !== undefined) unset = true;
                return resolved;
            });
            // A local binding can explicitly clear the authored color. With no binding, keep the CSS fallback.
            return value.ok && (unset || value.value === undefined) ? inheritedColor() : value;
        },
        write: (r, g, b, a) => {
            restoreTint ??= captureTint();
            if (restoreTint !== undefined) setTint(r, g, b, a);
        },
        restore: () => {
            restoreTint?.();
            restoreTint = undefined;
        },
    });
}

type ImageSize = Binding<number | "auto"> | undefined;

const inlineBlocks: Partial<Record<UIElement["kind"], true>> = {
    button: true, checkbox: true, range: true, listbox: true, editbox: true, image: true, texture: true,
    statusbar: true, cooldown: true,
};

/**
 * CSS defaults for `cssFlow`: a frame is a block, text is inline, a control is inline-block. Anchored and absolutely
 * positioned nodes keep theirs: they are placed by hand, and their children keep that placement too.
 */
function withDefaultDisplay(node: UIElement): UIElement {
    const props = node.props as { anchor?: unknown; style?: NativeStyle };
    if (props.anchor !== undefined || props.style?.position === "absolute" || props.style?.display !== undefined
        || props.style?.layoutDisplay !== undefined) return node;
    const display = node.kind === "frame" ? "block" : node.kind === "text" ? "inline" : inlineBlocks[node.kind] ? "inline-block" : undefined;
    if (display === undefined) return node;
    return { ...node as OwnedRecord<UIElement>,
        props: { ...node.props as OwnedRecord<typeof node.props>, style: { ...props.style as OwnedRecord<NativeStyle> | undefined, display } } } as UIElement;
}

function flowContainer(display: NativeStyle["display"]) {
    return display === "flex" || display === "grid" || display === "block" || display === "inline" || display === "inline-block";
}

function hideStockControlArt(control: Frame, caption?: FontString) {
    for (const raw of [...control.GetRegions(), ...control.GetChildren()]) {
        const region = reveal(raw) as Pick<Frame, "Hide"> | undefined;
        if (region !== undefined && region !== caption) region.Hide();
    }
}

function mountRangeArtView(slider: FrameMap["Slider"], size: number, render: NativeRangeSkin["render"], scope: RuntimeScope,
    options: MountOptions, group: LogicalGroup, environment?: StyleEnvironment) {
    const art = mountRangeArt(slider, size, scope);
    if (!art.ok) return art;
    const visual = withReactiveScope(scope, render);
    if (!visual.ok) return visual;
    const failure = mountChild(art.value.track, visual.value.track, scope, options, group, undefined, environment)
        ?? mountChild(art.value.fill, visual.value.fill, scope, options, group, undefined, environment)
        ?? mountChild(art.value.thumb, visual.value.thumb, scope, options, group, undefined, environment);
    return failure ?? art;
}

function hideCheckboxArt(check: FrameMap["CheckButton"], caption?: FontString) {
    hideStockControlArt(check, caption);
    check.ClearNormalTexture();
    check.ClearPushedTexture();
    check.ClearHighlightTexture();
    check.ClearDisabledTexture();
    reveal(check.GetCheckedTexture())?.SetAlpha(0);
    reveal(check.GetDisabledCheckedTexture())?.SetAlpha(0);
}

function bindSkinCaption(caption: FontString, label: string, style: StyleClass, scope: RuntimeScope,
    options: NativeViewOptions, environment?: StyleEnvironment,
    position?: { parent: Frame; onTextPaint?: Parameters<typeof bindTextColor>[3] }) {
    const prepared = prepareCssStyle(scope, { style: resolveStyleClasses(style).style }, environment, false);
    if (!prepared.ok) return prepared;
    const props = prepared.value.props;
    if (position !== undefined && props.style?.position === "absolute") {
        caption.ClearAllPoints();
        const placed = place(caption, position.parent, props, scope);
        if (placed !== undefined) return placed;
    }
    options.text?.(caption, { ...props as OwnedRecord<typeof props>, value: label }, scope);
    const appearance = inheritTextStyle(undefined, props.style, environment, undefined, undefined, prepared.value.read);
    return bindTextTypography(caption, scope, {}, appearance, options)
        ?? bindTextColor(caption, scope, appearance?.color, position?.onTextPaint);
}

const protectedCombatView = fail("Combat-updating views require owned, unprotected JSX");

function mountViewChildren(children: NativeChildren, scope: RuntimeScope, stages: InitialViewStages | undefined,
    mount: (this: void, child: UIElement) => Failure | undefined, finish?: Job): Failure | undefined {
    if (stages?.accepts() === true && children.length > 0) {
        if (finish !== undefined) stages.push(scope, finish);
        for (let index = children.length - 1; index >= 0; index--) {
            const child = children[index];
            stages.push(scope, () => mount(child));
        }
        return;
    }
    for (const child of children) {
        const failure = mount(child);
        if (failure !== undefined) return failure;
    }
    return finish?.() ?? undefined;
}

function atomicMount(options: MountOptions): MountOptions {
    return options.initialStages === undefined ? options : { ...options as OwnedRecord<MountOptions>, initialStages: undefined };
}

function listMount(node: Element<"keyedList">, options: MountOptions) {
    const stages = options.initialStages;
    return stages?.accepts() === true && node.props.stageRow === undefined
        ? stageInitialRows(stages, node.props.mount) : node.props.mount;
}

function keyedRowMount(node: Element<"keyedList">, options: MountOptions) {
    const atomic = atomicMount(options);
    let stageFirst = node.props.stageFirstRow === true;
    return <Mounted>(tree: UIElement, scope: RuntimeScope, mount: (this: void, row: MountOptions) => Result<Mounted>): Result<Mounted> => {
        const initialRow = stageFirst;
        stageFirst = false;
        const complete = node.props.stageRow?.(tree, scope);
        if (complete === undefined) return mount(initialRow || node.props.stageRow === undefined && options.initialStages?.accepts() === true ? options : atomic);
        const layout = initialLayoutQueue();
        const stages = stageInitialView(scope, layout, failure => {
            complete(failure);
            return failure;
        }, "Settings page");
        const result = mount({ ...atomic as OwnedRecord<MountOptions>, unprotectedOnly: true,
            initialStages: stages, stageInitialLayout: layout.stage });
        if (result.ok) stages.start();
        else complete(result);
        return result;
    };
}

function mountFrame(frame: Frame, parent: FrameParent, node: Element<"frame">, scope: RuntimeScope,
    options: MountOptions, group: LogicalGroup, motion?: TransitionOptions, environment?: StyleEnvironment, skipStyleLevel = false,
    flow?: NativeLayoutGroup, typography?: NativeTextStyle, liveStyle?: ReadCssStyle, unanchored = false): Failure | undefined {
    const { style } = node.props;
    const display = style?.display;
    const paint = createNativePaintState(style, environment);
    if (options.regionsOnly === "native-owned" && (flowContainer(display) || style?.overflow === "scroll"
        || paint?.needs("hover") === true || paint?.needs("active") === true)) {
        return fail("Native-owned overlays require passive artwork");
    }
    if (options.unprotectedOnly === true && options.scrollArea !== undefined && style?.overflow === "scroll") return protectedCombatView;
    if (node.props.nativeRelativeLayout === true) {
        const marked = markRelativeLayout(frame, scope);
        if (!marked.ok) return marked;
    }
    const container = flowContainer(display) && style?.overflow !== "scroll";
    const decorativeBorder = node.props.nativeRoundedArt === true;
    let geometry: Layout = includeCssBorderPadding(scope, node.props, liveStyle, decorativeBorder);
    if (unanchored) geometry = { ...geometry as OwnedRecord<typeof geometry>, unanchored: true };
    // A block that is not in a flow (a view root) takes its parent's width, as a block in the page does.
    if (options.cssFlow === true && flow === undefined && display === "block" && style?.position !== "absolute"
        && geometry.width === undefined && geometry.style?.width === undefined) geometry = { ...geometry as OwnedRecord<typeof geometry>, fullWidth: true };
    const flex = flow !== undefined && node.props.anchor === undefined && node.props.style?.position !== "absolute"
        ? attachLayoutItem(flow, frame, parent, geometry, scope, container)
        : container ? mountLayoutRoot(frame, parent, geometry, scope, options.layoutDiagnostics, options.stageInitialLayout, undefined, options.layoutLabel) : undefined;
    if (flex?.ok === false) return flex;
    const endBefore = options.frameEndBefore?.(parent, node.props);
    const placed = placeFrame(frame, parent, geometry, scope, motion, skipStyleLevel, flex?.value, paint, undefined,
        endBefore === undefined ? undefined : { kind: "frame", target: endBefore }, options.regionsOnly === "native-owned")
        ?? bindFramePaint(frame, style, paint, scope, options, motion, environment, liveStyle, undefined, node.props.nativeRoundedArt);
    if (placed) return placed;
    options?.frame?.(frame, node.props, scope);
    const logical = options.skipArtworkNodes === true ? undefined : mountViewNode(scope, group, "frame", frame, node.props);
    const appearance = inheritTextStyle(typography, style, environment, paint, undefined, liveStyle);
    let childParent = frame;
    let childrenLayout = container ? flex?.value.group : undefined;
    if (style !== undefined && (style.border !== undefined || style.overflow !== undefined)) {
        const content = mountCssContent(scope, frame, style, childrenLayout, options, liveStyle, decorativeBorder,
            options.stageInitialLayout, options.layoutLabel);
        if (!content.ok) return content;
        childParent = content.value.frame;
        childrenLayout = content.value.layout;
    }
    if (node.props.nativeImageLayers !== undefined) {
        const layers = mountImageLayers(childParent, scope, node.props.nativeImageLayers);
        if (layers !== undefined) return layers;
    }
    const childOptions = childMountOptions(options, frame, scope, style, container);
    const finish = () => attachRef(scope, node.props.ref, frame)
        ?? (options.passiveStockArtwork === true ? undefined
            : bindElementEvents(frame, node.props, scope, options.newEventScope, options.elementEvents, undefined, false, logical, paint))
        ?? (logical === undefined ? undefined : finishViewNode(scope, logical, node.props.nodeRef));
    return mountViewChildren(node.children as NativeChildren, scope, options.initialStages,
        child => mountChild(childParent, child, scope, childOptions, logical ?? group, undefined, environment, childrenLayout, appearance), finish);
}

function imageFillsAxis(length: NativeStyle["width"], start: NativeStyle["left"], end: NativeStyle["right"]): boolean {
    if (start === undefined || end === undefined) return false;
    const value = reveal(length);
    // With auto sizing, two insets determine the rendered dimension. Keep the existing edge-to-edge 100% form.
    return length === undefined || value === "auto" || value === "100%" && reveal(start) === 0 && reveal(end) === 0;
}

function mountText(parent: Frame, node: Element<"text">, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    motion?: TransitionOptions, environment?: StyleEnvironment, flow?: NativeLayoutGroup, typography?: NativeTextStyle,
    liveStyle?: ReadCssStyle): Failure | undefined {
    const { value, align, font, fontSize, heading, style } = node.props;
    const color = node.props.color ?? style?.color;
    const order = style?.zIndex;
    const text = parent.CreateFontString(undefined, "OVERLAY", font ?? "GameFontNormal",
        order === undefined || !Number.isInteger(order) ? undefined : drawOrder(order));
    if (options.regionsOnly === true) scope.onDispose(() => text.Hide());
    const maxLines = reveal(node.props.nativeMaxLines ?? style?.lineClamp);
    if (maxLines !== undefined && Number.isInteger(maxLines) && maxLines > 0) text.SetMaxLines?.(maxLines);
    const typographyStyle = inheritTextStyle(typography, style, environment, undefined, node.props.color, liveStyle);
    const nativeFormat = node.props.nativeTextFormat;
    const content = createTextContent(text, style, typographyStyle, options, nativeFormat !== undefined);
    const nowrap = style?.whiteSpace === "nowrap";
    // place() never attaches absolutely positioned text to the flow. A counter or threat percentage
    // can change every frame without changing the geometry of the rest of the plate.
    const measure = node.props.anchor === undefined && style?.position !== "absolute"
        ? flow?.textMeasure(text, content?.measureText, nowrap, maxLines) : undefined;
    const minimum = measure === undefined || nowrap ? undefined : () => reveal(text.CanWordWrap()) === true ? 0 : undefined;
    const paint = createNativePaintState(style, environment);
    const startAfter = options.textStartAfter?.(parent, node.props);
    const endBefore = options.textEndBefore?.(parent, node.props);
    const placed = place(text, parent, node.props, scope, motion, flow, measure, minimum, paint, content?.width,
        startAfter === undefined ? undefined : { kind: "text", target: startAfter },
        endBefore === undefined ? undefined : { kind: "text", target: endBefore }, options.regionsOnly === "native-owned");
    if (placed) return placed;
    const logical = options.skipArtworkNodes === true ? undefined : mountViewNode(scope, group, "text", text, node.props);
    options?.text?.(text, node.props, scope);
    function changedMetrics(this: void) {
        content?.refresh();
        if (measure !== undefined) flow?.enqueue(flow.owner);
    }
    const size = fontSize ?? style?.fontSize ?? (heading === undefined ? undefined : headingSizes[heading - 1]);
    if (typographyStyle === undefined && align !== undefined) text.SetJustifyH(align);
    const configured = typographyStyle !== undefined
        ? bindTextTypography(text, scope, node.props, typographyStyle, options, changedMetrics)
        : size === undefined ? undefined : bind(scope, size, next => {
        if (isSecret(next) || !Number.isFinite(next) || next <= 0) return;
        if (options?.fontSize) options.fontSize(text, next);
        else text.SetTextHeight(next);
        changedMetrics();
    });
    if (configured !== undefined) return configured;
    const spacing = reveal(node.props.nativeTextSpacing);
    if (spacing !== undefined && Number.isFinite(spacing)) text.SetSpacing(spacing);
    const vertical = reveal(node.props.nativeTextVerticalAlign);
    if (vertical !== undefined) text.SetJustifyV(vertical);
    return (paint?.usesColor === true ? undefined : bindTextColor(text, scope, typographyStyle?.color,
        undefined, typographyStyle?.colorMotion, options.reduceMotion, typographyStyle?.buttonTiming, style?.transitions?.color))
        ?? bindRegionPaint(parent, text, style, paint, scope, options, motion, environment, liveStyle, paint?.usesColor !== true ? undefined
            : { base: color, fallback: typographyStyle?.color, read: () => text.GetTextColor(),
                write: (r, g, b, a) => text.SetTextColor(r, g, b, a) })
        ?? content?.watchTransform(scope, changedMetrics)
        ?? (nativeFormat === undefined && content === undefined && measure === undefined ? bindOn(scope, value, text, applyText, validateNativeText)
            : bind(scope, value, next => {
                if (nativeFormat !== undefined) {
                    const formatted = text.SetFormattedText as (this: FontString, pattern: string, value: string) => void;
                    formatted.call(text, nativeFormat, next);
                } else if (content === undefined) text.SetText(next);
                else content.set(next);
                if (measure !== undefined) flow?.enqueue(flow.owner);
            }, validateNativeText))
        ?? attachRef(scope, node.props.ref, text) ?? bindRegionEvents(parent, text, node.props, scope, options, logical, paint)
        ?? (logical === undefined ? undefined : finishViewNode(scope, logical, node.props.nodeRef));
}

const noIntrinsicImage: Element<"image">["props"]["src"] = { path: "" };

function mountImage(parent: Frame, node: Element<"image"> | Element<"texture">, scope: RuntimeScope, options: MountOptions,
    group: LogicalGroup, motion?: TransitionOptions, environment?: StyleEnvironment, flow?: NativeLayoutGroup,
    typography?: NativeTextStyle, liveStyle?: ReadCssStyle): Failure | undefined {
    const { width, height, style, verticalGradient, nativePixelSnap, nativeDesaturated } = node.props;
    const src = node.kind === "image" ? node.props.src : noIntrinsicImage;
    const automatic = flow !== undefined && node.props.anchor === undefined;
    const absolute = node.props.anchor === undefined && style?.position === "absolute"
        && style.margin === undefined && style.autoMargin === undefined;
    const widthLimits = style?.minWidth !== undefined || style?.maxWidth !== undefined;
    const heightLimits = style?.minHeight !== undefined || style?.maxHeight !== undefined;
    const widthInsets = absolute && width === undefined && imageFillsAxis(style.width, style.left, style.right);
    const heightInsets = absolute && height === undefined && imageFillsAxis(style.height, style.top, style.bottom);
    // A single stretched axis is explicit, so intrinsic image sizes still work as before.
    const stretchesWidth = widthInsets && (heightInsets || (style?.width === "auto" && src.width === undefined));
    const stretchesHeight = heightInsets && (widthInsets || (style?.height === "auto" && src.height === undefined));
    const fillsWidth = stretchesWidth && !widthLimits;
    const fillsHeight = stretchesHeight && !heightLimits;
    const relative = width === undefined && mayUsePercentage(style?.width) || height === undefined && mayUsePercentage(style?.height);
    const sized = relative || widthLimits || heightLimits || style?.aspectRatio !== undefined;
    const manual = !(fillsWidth && fillsHeight) && (!automatic || style?.position === "absolute" && sized);
    const lengths = manual && sized ? bindCssSizes(scope, parent, width, height, {
        aspectRatio: style?.aspectRatio,
        width: fillsWidth ? undefined : style?.width, height: fillsHeight ? undefined : style?.height,
        minWidth: style?.minWidth, maxWidth: style?.maxWidth, minHeight: style?.minHeight, maxHeight: style?.maxHeight,
        left: stretchesWidth && widthLimits ? style?.left : undefined, right: stretchesWidth && widthLimits ? style?.right : undefined,
        top: stretchesHeight && heightLimits ? style?.top : undefined, bottom: stretchesHeight && heightLimits ? style?.bottom : undefined,
    }, "image") : undefined;
    if (lengths?.ok === false) return lengths;
    const dimensions = manual ? manualImageSize(scope, src,
        (lengths?.value.width ?? width ?? (fillsWidth ? undefined : style?.width)) as ImageSize,
        (lengths?.value.height ?? height ?? (fillsHeight ? undefined : style?.height)) as ImageSize,
        fillsWidth, fillsHeight, sized, lengths?.value.limits) : undefined;
    if (dimensions?.ok === false) return dimensions;
    const order = style?.zIndex;
    const texture = order === undefined || !Number.isInteger(order)
        ? parent.CreateTexture(undefined, "ARTWORK")
        : parent.CreateTexture(undefined, "OVERLAY", undefined, drawOrder(order));
    if (options.regionsOnly === true) scope.onDispose(() => texture.Hide());
    if (nativePixelSnap === false) {
        texture.SetSnapToPixelGrid?.(false);
        texture.SetTexelSnappingBias?.(0);
    }
    if (style?.blendMode !== undefined) texture.SetBlendMode(style.blendMode);
    if (node.kind === "image") {
        texture.SetTexture(src.path);
        coordinates(texture, style?.mirror, 0, src.uMax ?? 1, 0, src.vMax ?? 1);
    } else {
        const { src: source, texCoords, blendMode, rotation, onSourceChange } = node.props;
        if (blendMode === "ADD") texture.SetBlendMode("ADD");
        if (rotation !== undefined) {
            const turned = bindOn(scope, rotation, texture, applyTextureRotation);
            if (turned !== undefined) return turned;
        }
        if (texCoords !== undefined) {
            const coordinates = bindValue(scope, texCoords, applyTextureCoordinates, sameReadable, undefined, texture);
            if (coordinates !== undefined) return coordinates;
        } else if (style?.mirror !== undefined) coordinates(texture, style.mirror, 0, 1, 0, 1);
        let mounted = false;
        const bound = onSourceChange === undefined ? bindOn(scope, source, texture, applyTextureSource) : bind(scope, source, value => {
            if (isSecret(value)) return;
            texture.SetTexture(value);
            if (mounted) onSourceChange(value);
        });
        if (bound !== undefined) return bound;
        mounted = true;
    }
    const paint = createNativePaintState(style, environment);
    const layoutStyle = lengths?.value.limits === undefined || style === undefined ? style
        : { ...style as OwnedRecord<NativeStyle>, minWidth: undefined, maxWidth: undefined, minHeight: undefined, maxHeight: undefined };
    // Both native points carry the parent size, including resizes after this image is mounted.
    const geometry = fillsWidth || fillsHeight
        ? { ...node.props as OwnedRecord<typeof node.props>, ...dimensions?.value as OwnedRecord<Partial<Layout>> | undefined, style: {
            ...layoutStyle as OwnedRecord<NativeStyle> | undefined, width: fillsWidth ? "auto" as const : style?.width, height: fillsHeight ? "auto" as const : style?.height,
        } }
        : dimensions === undefined ? node.props : { ...node.props as OwnedRecord<typeof node.props>,
            ...dimensions.value as OwnedRecord<typeof dimensions.value>, style: layoutStyle };
    const fit = style?.objectFit;
    const mapped = fit !== undefined && fit !== "fill" && src.width !== undefined && src.height !== undefined
        ? imageFit(texture, src, fit, style?.objectPosition, style?.mirror) : undefined;
    const fittedGeometry = mapped !== undefined && automatic && !absolute
        ? { ...geometry as OwnedRecord<typeof geometry>, fitRect: mapped } : geometry;
    const placed = place(texture, parent, fittedGeometry, scope, motion, flow,
        automatic ? width => {
            const natural = imageSize(src, width);
            return { width: natural.width ?? 0, height: natural.height ?? 0 };
        } : undefined, undefined, paint, undefined, undefined, undefined, options.regionsOnly === "native-owned");
    if (placed) return placed;
    if (mapped !== undefined && (!automatic || absolute)) {
        const w = geometry.width ?? style?.width, h = geometry.height ?? style?.height;
        const fitted = fitStandalone(scope, texture, parent, mapped, fit === "contain", fillsWidth && fillsHeight,
            typeof w === "number" ? w : undefined, typeof h === "number" ? h : undefined, style);
        if (fitted) return fitted;
    }
    const logical = options.skipArtworkNodes === true ? undefined : mountViewNode(scope, group, "image", texture, node.props);
    if (style?.maskImage !== undefined) {
        const applied = mountImageMask(scope, parent, texture, style.maskImage, options.regionsOnly === "native-owned");
        if (!applied.ok) return applied;
    }
    if (nativeDesaturated === undefined && style?.grayscale === true) texture.SetDesaturated(true);
    if (nativeDesaturated !== undefined) {
        const desaturated = bindOn(scope, nativeDesaturated, texture, applyDesaturated);
        if (desaturated !== undefined) return desaturated;
    }
    if (verticalGradient !== undefined) {
        const createColor = api.CreateColor;
        const hasGradient = createColor !== undefined && texture.SetGradient !== undefined;
        if (hasGradient) texture.SetColorTexture(1, 1, 1, 1);
        const gradientFailure = bindValue(scope, verticalGradient, gradient => {
            if (hasGradient) texture.SetGradient?.("VERTICAL", createColor(...gradient.bottom), createColor(...gradient.top));
            else texture.SetColorTexture(...gradient.fallback);
        });
        if (gradientFailure !== undefined) return gradientFailure;
    }
    if (node.kind === "image") options?.image?.(texture, parent, node.props);
    const inherited = node.props.inheritColor === true ? typography : undefined;
    return bindNativeTint(scope, style, paint, options, (r, g, b, a) => texture.SetVertexColor(r, g, b, a),
        () => captureImageTint(texture), motion, environment, liveStyle, inherited?.color,
        node.props.cssVars, inherited?.buttonTiming, inherited?.buttonTiming === undefined ? undefined : () => reveal(texture.IsVisible()) === true)
        ?? bindRegionPaint(parent, texture, style, paint, scope, options, motion, environment, liveStyle)
        ?? attachRef(scope, node.props.ref, texture) ?? bindRegionEvents(parent, texture, node.props, scope, options, logical, paint)
        ?? (logical === undefined ? undefined : finishViewNode(scope, logical, node.props.nodeRef));
}

function hasInteractivePaint(style: NativeStyle | undefined, kind: UIElement["kind"]) {
    if (kind !== "button" && kind !== "editbox") return false;
    const variants = style?.stateStyles as OwnedReadonlyArray<StateStyleVariant> | undefined;
    if (variants === undefined) return false;
    for (const variant of variants) {
        for (const state of variant.when as OwnedReadonlyArray<StyleState>) {
            if (state === "hover" || state === "active" || state === "disabled" || (kind === "editbox" && state === "focus")) return true;
        }
    }
    return false;
}

function mountButtonContent(button: FrameMap["Button"], node: Element<"button">, scope: RuntimeScope, options: MountOptions,
    group: LogicalGroup, paint: NativePaintState | undefined, motion: TransitionOptions | undefined,
    environment: StyleEnvironment | undefined, typography: NativeTextStyle | undefined, liveStyle: ReadCssStyle | undefined,
    buttonTiming: ButtonPaintTiming | undefined, flow?: NativeLayoutGroup): Failure | undefined {
    const appearance = inheritTextStyle(typography, node.props.style, environment, paint, undefined, liveStyle,
        options.inheritedTextColorDuration, buttonTiming);
    const nested = childMountOptions(options, button, scope, node.props.style);
    const childOptions = atomicMount(node.props.nativeBinding === undefined
        ? nested : { ...nested as OwnedRecord<MountOptions>, passiveStockArtwork: true });
    for (const child of node.children as NativeChildren) {
        const failure = mountChild(button, child, scope, childOptions, group, undefined, environment, flow, appearance);
        if (failure) return failure;
    }
    const label = paint?.usesColor === true ? button.GetFontString() : undefined;
    return bindFramePaint(button, node.props.style, paint, scope, options, motion, environment, liveStyle,
        label === undefined ? undefined : { read: () => label.GetTextColor(), write: (r, g, b, a) => label.SetTextColor(r, g, b, a) },
        node.props.nativeRoundedArt, buttonTiming);
}

// Global names this addon's view gave to buttons. A remount may take its own name again, never a foreign global.
const namedButtons = new Set<string>();

function claimButtonName(name: string | undefined): Failure | undefined {
    if (name === undefined) return undefined;
    if (isSecret(name) || typeof name !== "string" || luaString.match(name, "^[%a_][%w_]*$") === undefined) {
        return fail("A button name must be a Lua identifier");
    }
    if (!namedButtons.has(name) && rawField(api, name) !== undefined) return fail("The global name " + name + " is already taken");
    namedButtons.add(name);
    return undefined;
}

function mountButton(parent: Frame, node: HostedButton, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    motion: TransitionOptions | undefined, environment: StyleEnvironment | undefined, flow: NativeLayoutGroup | undefined,
    typography: NativeTextStyle | undefined, rootControl: { unanchored?: boolean; attach(this: void, frame: Frame): void } | undefined,
    liveStyle: ReadCssStyle | undefined, manualControl: ManualControlBindings | undefined): Failure | undefined {
    const { value, unstyled, disabled, checked } = node.props;
    const buttonRoot = node.buttonRoot;
    if (rootControl === undefined && buttonRoot !== undefined)
        return fail("A hosted button must be the root of its own view");
    const stock = node.props.nativeBinding;
    const { secureAction, secureActionSlot, secureClickTarget, secureMacro, secureUnit, secureUnitMenu, secureUnitPing, onReceiveDrag } = node.props;
    const secureKinds = (secureAction === undefined ? 0 : 1) + (secureActionSlot === undefined ? 0 : 1) + (secureClickTarget === undefined ? 0 : 1)
        + (secureMacro === undefined ? 0 : 1) + (secureUnit === undefined ? 0 : 1);
    if (secureKinds > 1) return fail("A button can have only one secure action");
    if (secureActionSlot !== undefined && (onReceiveDrag !== undefined || node.props.onMove !== undefined || node.props.onDrag !== undefined)) {
        return fail("An action slot button owns its drag and drop");
    }
    if (secureUnit !== undefined && node.props.shown !== undefined) return fail("A secure unit button owns its visibility");
    if (secureUnitMenu === true && secureUnit === undefined) return fail("A secure unit menu needs secureUnit");
    if (secureUnitPing === true && secureUnit === undefined) return fail("A pingable unit button needs secureUnit");
    const secure = secureKinds > 0;
    if (stock !== undefined && (secure || hasElementInput(node.props) || onReceiveDrag !== undefined ||
        node.props.onMove !== undefined || node.props.onDrag !== undefined ||
        !(node.children as NativeChildren).every(child => isNativeRegionTree(child, true, true)))) {
        return fail("A native button view must render passive button artwork");
    }
    if (secure && !unlockedActionSlot()) return fail("Secure action buttons must mount outside combat");
    const plain = unstyled === true || secure;
    const factory = plain || stock !== undefined ? undefined : options?.createButton;
    if (factory !== undefined && node.props.name !== undefined) return fail("A named button cannot come from a custom button factory");
    const naming = claimButtonName(node.props.name);
    if (naming !== undefined) return naming;
    const created = factory === undefined ? undefined : protect(() => factory(parent, node.props, scope));
    if (created?.ok === false) return created;
    const custom = created?.value;
    const template = secureUnitPing === true ? secureUnitTemplate("SecureActionButtonTemplate", true)
        : secure ? "SecureActionButtonTemplate" : plain ? undefined : "UIPanelButtonTemplate";
    const button = custom ?? createFrame("Button", node.props.name, parent, template);
    rootControl?.attach(button);
    const duration = options.inheritedTextColorDuration;
    const colorMotion = options.buttonPaintMotion?.(button, node.props);
    const paint = createNativePaintState(node.props.style, environment, duration !== undefined, colorMotion?.repaint);
    const buttonTiming: ButtonPaintTiming | undefined = colorMotion === undefined ? undefined
        : { ...colorMotion as OwnedRecord<typeof colorMotion>, change: paint?.colorChange, visible: () => reveal(button.IsVisible()) === true };
    const startAfter = options.buttonStartAfter?.(parent, node.props);
    const deferred = secure && node.props.deferContentUntilShown === true && node.props.anchor !== undefined
        && options.bindings !== "manual" && motion === undefined && node.props.style?.display !== "none" ? node.props.shown : undefined;
    const unanchored = rootControl?.unanchored === true;
    const width = !secure && node.props.width === undefined ? readLayoutValue(node.props.style?.width) : undefined;
    if (width?.ok === false) return width;
    const intrinsic = isIntrinsicWidth(width?.value);
    const display = node.props.style?.display;
    const contentFlow = !secure && (node.children as NativeChildren).length > 0 && (intrinsic || flowContainer(display));
    let geometry: Layout = node.props;
    if (unanchored || deferred !== undefined) geometry = { ...geometry as OwnedRecord<Layout>, unanchored, shown: deferred === undefined ? node.props.shown : undefined };
    if (contentFlow && !flowContainer(display)) {
        geometry = { ...geometry as OwnedRecord<Layout>, style: { ...geometry.style as OwnedRecord<NativeStyle>, display: "flex" } };
    }
    if (intrinsic || contentFlow) geometry = includeCssBorderPadding(scope, geometry, liveStyle, node.props.nativeRoundedArt);
    const measure = intrinsic && !contentFlow ? () => {
        const label = button.GetFontString();
        return { width: reveal(label?.GetUnboundedStringWidth()) ?? 0, height: reveal(label?.GetStringHeight()) ?? 0 };
    } : undefined;
    const layout = !intrinsic && !contentFlow ? undefined
        : flow !== undefined && geometry.anchor === undefined && geometry.style?.position !== "absolute"
            ? attachLayoutItem(flow, button, parent, geometry, scope, contentFlow, measure)
            : mountLayoutRoot(button, parent, geometry, scope, options.layoutDiagnostics, options.stageInitialLayout, measure, options.layoutLabel);
    if (layout?.ok === false) return layout;
    const item = layout?.value;
    const bindFlags = () => (disabled === undefined ? undefined : bind(scope, disabled, next => {
            if (isSecret(next)) return;
            button.SetEnabled(!next);
            paint?.set("disabled", next);
        })) ?? (paint?.needs("checked") !== true || checked === undefined ? undefined : bind(scope, checked, next => {
            const selected = reveal(next);
            if (selected !== undefined) paint.set("checked", selected);
        }));
    // In a manual paint batch the authored flags must refresh before opacity and color consume them.
    const flagsFirst = options.bindings === "manual" || buttonTiming !== undefined;
    const failure = (flagsFirst ? bindFlags() : undefined)
        ?? placeFrame(button, parent, geometry, scope, motion, false, item ?? flow, paint,
            startAfter === undefined ? undefined : { kind: "button", target: startAfter }, undefined, undefined, stock?.state.ready)
        ?? (plain ? undefined : bind(scope, value, next => {
            button.SetText(next);
            if (measure !== undefined) item?.group.enqueue(item.container);
        }))
        ?? (flagsFirst ? undefined : bindFlags());
    if (failure) return failure;
    if (disabled === undefined && paint?.needs("disabled") === true) paint.set("disabled", reveal(button.IsEnabled()) === false);
    const logical = mountViewNode(scope, group, "button", button, node.props);
    if (stock !== undefined) {
        return mountButtonContent(button, node, scope, options, logical, paint, motion, environment, typography, liveStyle, buttonTiming,
            contentFlow ? item?.group : undefined)
            ?? bindStockButton(button, stock, scope, interactiveControlPaint(paint, manualControl?.flush), options.stageInitialLayout)
            ?? attachRef(scope, node.props.ref, button)
            ?? finishViewNode(scope, logical, node.props.nodeRef);
    }
    const action = secureAction !== undefined ? bindSecureAction(button, scope, secureAction, onReceiveDrag)
        : secureActionSlot !== undefined ? bindSecureActionSlot(button, scope, secureActionSlot)
        : secureClickTarget !== undefined ? bindSecureClickTarget(button, secureClickTarget)
        : secureMacro !== undefined ? bindSecureMacro(button, scope, secureMacro) ?? listenForDrop(button, scope, onReceiveDrag)
        : secureUnit !== undefined ? bindSecureUnit(button, scope, secureUnit, secureUnitMenu === true) : listenForDrop(button, scope, onReceiveDrag);
    if (action !== undefined) return action;
    const move = bindButtonMove(button, scope, node.props);
    if (move !== undefined) return move;
    bindButtonDrag(button, scope, node.props);
    const content = deferred === undefined
        ? mountButtonContent(button, node, scope, options, logical, paint, motion, environment, typography, liveStyle, buttonTiming,
            contentFlow ? item?.group : undefined)
        : bindActionVisibility(button, scope, deferred, owner => mountButtonContent(button, node, owner, options,
            mountLogicalGroup(owner, logical), paint, motion, environment, typography, liveStyle, buttonTiming));
    if (content !== undefined) return content;
    const observedState = options.buttonPaintStateChanged;
    const stateChanged = observedState === undefined && buttonTiming === undefined ? undefined
        : (state: Parameters<NativePaintState["set"]>[0], active: boolean) => {
            const refresh = observedState?.(button, state, active);
            return buttonTiming !== undefined || refresh === true;
        };
    return buttonRoot?.attach(scope, button, parent)
        ?? attachRef(scope, node.props.ref, button)
        ?? bindElementEvents(button, node.props, scope, options.newEventScope, options.elementEvents, button, custom !== undefined,
            logical, interactiveControlPaint(paint, manualControl?.flush, stateChanged))
        ?? finishViewNode(scope, logical, node.props.nodeRef);
}

function usableCooldown(value: CooldownValue | NativeCooldown | undefined): value is CooldownValue {
    if (isSecret(value) || typeof value !== "object" || value === null || "nativeDuration" in value) return false;
    const start = reveal(value.start);
    const duration = reveal(value.duration);
    const rate = reveal(value.rate);
    return typeof start === "number" && Number.isFinite(start) && start >= 0
        && typeof duration === "number" && Number.isFinite(duration) && duration > 0
        && typeof rate === "number" && Number.isFinite(rate) && rate > 0;
}

function sameCooldown(previous: CooldownValue | NativeCooldown | undefined, next: CooldownValue | NativeCooldown | undefined): boolean {
    // Secret timing cannot be compared; two in a row both leave the dial unchanged.
    if (isSecret(previous) || isSecret(next)) return isSecret(previous) && isSecret(next);
    const previousNative = readNativeCooldown(previous);
    const nextNative = readNativeCooldown(next);
    if (previousNative !== undefined || nextNative !== undefined) return previous === next;
    if (!usableCooldown(previous)) return !usableCooldown(next);
    return usableCooldown(next) && previous.start === next.start && previous.duration === next.duration && previous.rate === next.rate;
}

function mountCooldown(parent: Frame, node: Element<"cooldown">, scope: RuntimeScope, nativeOwned: boolean, motion?: TransitionOptions,
    environment?: StyleEnvironment, flow?: NativeLayoutGroup): Failure | undefined {
    const cooldown = createFrame("Cooldown", undefined, parent, "CooldownFrameTemplate");
    if (!nativeOwned) scope.onDispose(() => cooldown.Hide());
    cooldown.EnableMouse(false);
    if (node.props.reverse !== undefined) cooldown.SetReverse(node.props.reverse);
    if (node.props.swipeTexture !== undefined) {
        cooldown.SetSwipeTexture(node.props.swipeTexture, 1, 1, 1, 1);
        cooldown.SetDrawEdge(false);
        cooldown.SetDrawBling(false);
        cooldown.SetHideCountdownNumbers(true);
        const color = node.props.style?.color;
        const tinted = color === undefined ? undefined : bindColor(scope, color, environment, literal => {
            const rgba = readCssColor(literal);
            if (rgba !== undefined) cooldown.SetSwipeColor(...rgba);
        });
        if (tinted !== undefined) return tinted;
    }
    if (node.props.edge !== undefined) cooldown.SetDrawEdge(node.props.edge);
    if (node.props.swipe !== undefined) cooldown.SetDrawSwipe(node.props.swipe);
    const countdown = node.props.countdown === undefined ? undefined : bind(scope, node.props.countdown, shown => {
        if (typeof shown === "boolean") cooldown.SetHideCountdownNumbers(!shown);
    });
    if (countdown !== undefined) return countdown;
    const placed = placeFrame(cooldown, parent, node.props, scope, motion, false, flow, undefined, undefined, undefined, nativeOwned);
    if (placed !== undefined) return placed;
    if (nativeOwned) return attachRef(scope, node.props.ref, cooldown);
    return bindValue(scope, node.props.value, timing => {
        const native = isSecret(timing) ? undefined : readNativeCooldown(timing);
        if (native !== undefined) cooldown.SetCooldownFromDurationObject(native, true);
        else if (usableCooldown(timing)) cooldown.SetCooldown(timing.start, timing.duration, timing.rate);
        else cooldown.Clear();
    }, sameCooldown) ?? attachRef(scope, node.props.ref, cooldown);
}

function mountEditBox(parent: Frame, node: Element<"editbox">, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    inputSkin: NativeViewOptions["inputSkin"], styledInput: NativeViewOptions["inputSkin"], skinnedHint: boolean,
    motion?: TransitionOptions, environment?: StyleEnvironment, flow?: NativeLayoutGroup, liveStyle?: ReadCssStyle,
    rootControl?: { unanchored?: boolean; attach(this: void, frame: Frame): void }, manualControl?: ManualControlBindings): Failure | undefined {
    const { style } = node.props;
    const { value, type, placeholder, unstyled, maxLetters, disabled, onChange, onFocus, onBlur, onEnter, onEscape, ref } = node.props;
    const edit = createFrame("EditBox", undefined, parent, unstyled ? undefined : "InputBoxTemplate");
    rootControl?.attach(edit);
    if (styledInput !== undefined) {
        for (const raw of [...edit.GetRegions()]) {
            const region = reveal(raw) as Texture | undefined;
            if (region !== undefined && reveal(region.GetObjectType()) === "Texture") region.Hide();
        }
    }
    if (unstyled) edit.SetFontObject(GameFontNormal);
    const paint = createNativePaintState(node.props.style, environment);
    const eventPaint = interactiveControlPaint(paint, manualControl?.flush);
    const geometry = rootControl?.unanchored === true ? { ...node.props as OwnedRecord<typeof node.props>, unanchored: true } : node.props;
    const placed = placeFrame(edit, parent, geometry, scope, motion, false, flow, paint);
    if (placed) return placed;
    edit.SetAutoFocus(false);
    if (type === "password") edit.SetPassword(true);
    if (maxLetters !== undefined) edit.SetMaxLetters(maxLetters);
    const hint = placeholder !== undefined || skinnedHint ? edit.CreateFontString(undefined, "OVERLAY", "GameFontDisableSmall") : undefined;
    const insetHint = styledInput?.caption.position === "absolute" ? undefined : hint;
    insetHint?.SetJustifyH("LEFT");
    insetHint?.SetJustifyV("MIDDLE");
    insetHint?.SetWordWrap(false);
    hint?.SetText(placeholder ?? "");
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
    if (onChange !== undefined || hint !== undefined) {
        edit.SetScript("OnTextChanged", (_, userInput) => {
            if (!scope.isActive()) return;
            if (userInput ? !enabled : !skinnedHint) return;
            const text = reveal(edit.GetText());
            if (text === undefined) return;
            hint?.SetShown(text === "");
            if (userInput) onChange?.(text);
        });
    }
    const focusPaint = paint?.needs("focus") === true;
    const nativeFocus = styledInput === undefined ? undefined : edit.GetScript("OnEditFocusGained");
    const nativeBlur = styledInput === undefined ? undefined : edit.GetScript("OnEditFocusLost");
    if (onFocus || focusPaint) edit.SetScript("OnEditFocusGained", frame => {
        nativeFocus?.(frame);
        if (!enabled || !scope.isActive()) return;
        if (focusPaint) eventPaint?.set("focus", true);
        onFocus?.();
    });
    if (onBlur || focusPaint) edit.SetScript("OnEditFocusLost", frame => {
        nativeBlur?.(frame);
        if (!scope.isActive()) return;
        if (focusPaint) eventPaint?.set("focus", false);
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
        if (onFocus || focusPaint) edit.SetScript("OnEditFocusGained", nativeFocus);
        edit.SetScript("OnEditFocusLost", nativeBlur);
        if (onEnter) edit.SetScript("OnEnterPressed", undefined);
        if (onEscape) edit.SetScript("OnEscapePressed", undefined);
        edit.ClearFocus();
    });
    if (ref) {
        const attached = attachViewRef(scope, ref, () => ({
            focus: () => {
                if (!scope.isActive() || !enabled || reveal(edit.IsVisible()) !== true) return false;
                edit.SetFocus();
                return true;
            },
            blur: () => {
                if (scope.isActive()) edit.ClearFocus();
            },
        }));
        if (attached !== undefined) return attached;
    }
    if (node.props.nativeImageLayers !== undefined) {
        const layers = mountImageLayers(edit, scope, node.props.nativeImageLayers);
        if (layers !== undefined) return layers;
    }
    options?.input?.(edit, node.props, scope, hint);
    if (styledInput !== undefined) {
        function syncEnabled() {
            const actual = reveal(edit.IsEnabled());
            if (actual === undefined) return;
            enabled = actual;
            eventPaint?.set("disabled", !actual);
        }
        syncEnabled();
        const hooked = hookSecureMethod(edit, "SetEnabled", syncEnabled, scope);
        if (!hooked.ok) return hooked;
    }
    if (hint !== undefined && placeholder !== undefined && inputSkin !== undefined) {
        const styled = bindSkinCaption(hint, placeholder, inputSkin.caption, scope, options, environment,
            styledInput === undefined ? undefined : { parent: edit });
        if (styled !== undefined) return styled;
    }
    const insets = bindEditInsets(edit, unstyled || styledInput !== undefined ? style?.padding : undefined, scope, insetHint);
    if (insets !== undefined) return insets;
    const alignment = bindEditTextAlign(edit, scope, style, liveStyle);
    if (alignment !== undefined) return alignment;
    const authoredColor = (unstyled || styledInput !== undefined) && (style?.color !== undefined || mediaPaint(style, "color"));
    const text = paint?.usesColor === true || authoredColor
        ? bindStatePaint(scope, paint, { environment, motion, reduceMotion: options.reduceMotion, liveStyle }, undefined, {
            fallback: () => ok((liveStyle?.() ?? style)?.color),
            read: () => edit.GetTextColor(),
            write: (r, g, b, a) => edit.SetTextColor(r, g, b, a),
        }) : undefined;
    return text ?? bindFramePaint(edit, node.props.style, paint, scope, options, motion, environment, liveStyle, undefined,
        node.props.nativeRoundedArt)
        ?? (eventPaint === undefined ? undefined
            : bindElementEvents(edit, {}, scope, options.newEventScope, options.elementEvents, undefined, true, undefined,
                eventPaint, styledInput !== undefined))
        ?? finishViewNode(scope, mountViewNode(scope, group, "editbox", edit, node.props), node.props.nodeRef);
}

function rejectProtectedElement(node: UIElement, options: NativeViewOptions | undefined): Failure | undefined {
    if (options?.unprotectedOnly !== true) return;
    if (node.kind === "slot" || node.kind === "portal" || node.kind === "frame" && node.props.secureStateHandler === true
        || node.kind === "button" && (node.props.secureAction !== undefined || node.props.secureActionSlot !== undefined
            || node.props.secureClickTarget !== undefined
            || node.props.secureMacro !== undefined || node.props.secureUnit !== undefined
            || options.createButton !== undefined && node.props.unstyled !== true)
        || node.kind === "scrollview" && options.scrollArea !== undefined) {
        return protectedCombatView;
    }
}

function readSliderValue<T extends number | boolean>(binding: Binding<T>): Result<T | undefined> {
    if (isSecret(binding)) return ok(undefined);
    if (!isBindingRef(binding)) return ok(binding as T);
    const value = binding.value;
    if (isSecret(value)) return ok(undefined);
    if (typeof value !== "object") return ok(value);
    return value.ok ? ok(reveal(value.value)) : value;
}

function mountRange(parent: Frame, node: Element<"range">, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    motion: TransitionOptions | undefined, flow: NativeLayoutGroup | undefined, environment: StyleEnvironment | undefined,
    liveStyle: ReadCssStyle | undefined, manualControl: ManualControlBindings | undefined) {
    const rangeSkin = options.rangeSkin;
    const { value, disabled, label, hideLabel, min, max, step = 1, onChange, onCommit, onCancel } = node.props;
    if (!Number.isFinite(step) || step <= 0) return fail("Invalid slider step");
    const slider = createFrame("Slider", undefined, parent, "OptionsSliderTemplate");
    slider.SetOrientation("HORIZONTAL");
    slider.SetValueStep(step);
    slider.SetObeyStepOnDrag(true);
    const caption = hideLabel ? undefined : slider.CreateFontString(undefined, "OVERLAY", "GameFontNormal");
    if (caption !== undefined) {
        caption.SetPoint("BOTTOM", slider, "TOP", 0, 4);
        caption.SetText(label);
    }
    let current = 0;
    let minimum: number | undefined;
    let maximum: number | undefined;
    let rangeDisabled = false;
    let syncArt: (() => void) | undefined;
    let applying = false;
    let disabledByBinding = true;
    let previouslyEnabled: boolean | undefined;
    let changedByPointer = false;
    function cancelAdjustment(this: void) {
        if (!changedByPointer) return;
        changedByPointer = false;
        onCancel?.();
    }
    const paint = createNativePaintState(node.props.style, environment);
    function applyEnabled(this: void, next: boolean) {
        const enabled = !next && !rangeDisabled && onChange !== undefined;
        if (enabled === previouslyEnabled) return;
        previouslyEnabled = enabled;
        slider.SetEnabled(enabled);
        if (!enabled) cancelAdjustment();
        paint?.set("disabled", !enabled);
    }
    const failure = placeFrame(slider, parent, node.props, scope, motion, false, flow, paint);
    if (failure) return failure;
    const binding = scope.watchEffect(() => {
        const low = readLayoutValue(min);
        if (!low.ok) return low;
        const high = readLayoutValue(max);
        if (!high.ok) return high;
        const { value: from } = low;
        const { value: to } = high;
        if (from === undefined || to === undefined || isSecret(from) || isSecret(to)
            || !Number.isFinite(from) || !Number.isFinite(to) || to < from) return fail("Invalid slider range");
        const requested = readSliderValue(value);
        if (!requested.ok) return requested;
        const locked = readSliderValue(disabled ?? false);
        if (!locked.ok) return locked;
        const boundsChanged = minimum !== from || maximum !== to;
        const next = requested.value;
        const visible = Math.max(from, Math.min(to, next !== undefined && Number.isFinite(next) ? next : current));
        const applied = runUntracked(() => {
            applying = true;
            if (boundsChanged) {
                if (minimum !== undefined) cancelAdjustment();
                minimum = from;
                maximum = to;
                rangeDisabled = from === to;
                slider.SetMinMaxValues(from, rangeDisabled ? from + step : to);
            }
            if (boundsChanged || visible !== current) {
                slider.SetValue(visible, false);
                current = reveal(slider.GetValue()) ?? from;
                syncArt?.();
            }
            disabledByBinding = locked.value ?? disabledByBinding;
            applyEnabled(disabledByBinding);
        }, scope.protect);
        applying = false;
        if (!applied.ok) return applied;
    });
    if (!binding.ok) return binding;
    if (rangeSkin !== undefined) hideStockControlArt(slider, caption);
    if (caption !== undefined) options.range?.(slider, caption, node.props, scope);
    if (onCommit !== undefined || onCancel !== undefined) {
        const hidden = hookScript(slider, "OnHide", cancelAdjustment, scope);
        if (!hidden.ok) return hidden;
    }
    if (onCommit !== undefined) {
        const complete = hookScript(slider, "OnMouseUp", (_slider, button) => {
            if (reveal(button) !== "LeftButton" || !changedByPointer) return;
            changedByPointer = false;
            onCommit();
        }, scope);
        if (!complete.ok) return complete;
    }
    if (onChange !== undefined) {
        slider.SetScript("OnValueChanged", (_, raw, userInput) => {
            if (applying || !userInput || !scope.isActive() || reveal(slider.IsEnabled()) !== true) return;
            const next = reveal(raw);
            if (next === undefined || next === current) return;
            slider.SetValue(current, false);
            changedByPointer = onCommit !== undefined || onCancel !== undefined;
            onChange(next);
        });
        scope.onDispose(() => slider.SetScript("OnValueChanged", undefined));
    }
    const logical = mountViewNode(scope, group, "range", slider, node.props);
    if (rangeSkin !== undefined) {
        const backdrop = slider as unknown as { SetBackdrop?(this: object, info?: unknown): void };
        backdrop.SetBackdrop?.(undefined);
        const eventPaint = interactiveControlPaint(paint, manualControl?.flush);
        if (eventPaint?.needs("disabled") === true) {
            const hooked = hookSecureMethod(slider, "SetEnabled", native => {
                const enabled = reveal(native.IsEnabled());
                if (enabled !== undefined) eventPaint.set("disabled", !enabled);
            }, scope);
            if (!hooked.ok) return hooked;
        }
        const captionFailure = caption === undefined || options.rangeSkin === undefined ? undefined : bindSkinCaption(caption, label, options.rangeSkin.caption, scope, options, environment);
        if (captionFailure !== undefined) return captionFailure;
        const art = mountRangeArtView(slider, rangeSkin.thumbSize, rangeSkin.render, scope, options, logical, environment);
        if (!art.ok) return art;
        syncArt = art.value.sync;
        return bindFramePaint(slider, node.props.style, paint, scope, options, motion, environment, liveStyle)
            ?? bindElementEvents(slider, {}, scope, options.newEventScope, options.elementEvents, undefined, false,
                logical, eventPaint, true)
            ?? art.value.installThumb(true)
            ?? finishViewNode(scope, logical, node.props.nodeRef);
    }
    return bindControlPaint(slider, node.props.style, paint, scope, options, motion, environment, liveStyle, paint?.usesColor !== true || caption === undefined
        ? undefined : { read: () => caption.GetTextColor(), write: (r, g, b, a) => caption.SetTextColor(r, g, b, a) })
        ?? finishViewNode(scope, logical, node.props.nodeRef);
}

/** Diagnostics for memory: what each mounted element allocates itself, without its children. */
export interface MountProfiler {
    /** The Lua heap size in KiB. */
    count(this: void): number;
    record(this: void, kind: string, className: string | undefined, selfKib: number): void;
}

let mountProfiler: MountProfiler | undefined;
let profiledChildren = 0;

/** Install or clear the mount profiler. It costs two heap reads per element, so use it only while measuring. */
export function setMountProfiler(this: void, profiler: MountProfiler | undefined): void {
    if (devBuild) mountProfiler = profiler;
}

function mountChild(parent: Frame, node: UIElement, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    motion?: TransitionOptions, inherited?: StyleEnvironment, flow?: NativeLayoutGroup, typography?: NativeTextStyle,
    rootControl?: { unanchored?: boolean; attach(this: void, frame: Frame): void }): Failure | undefined {
    if (devBuild) {
        const profiler = mountProfiler;
        if (profiler !== undefined) {
            const outer = profiledChildren;
            profiledChildren = 0;
            const start = profiler.count();
            const failure = mountElement(parent, node, scope, options, group, motion, inherited, flow, typography, rootControl);
            const total = profiler.count() - start;
            const className = (node.props as { className?: unknown }).className;
            profiler.record(node.kind, typeof className === "string" ? className : undefined, total - profiledChildren);
            profiledChildren = outer + total;
            return failure;
        }
    }
    return mountElement(parent, node, scope, options, group, motion, inherited, flow, typography, rootControl);
}

function deferCooldown(parent: Frame, node: Element<"cooldown">, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    motion?: TransitionOptions, inherited?: StyleEnvironment, flow?: NativeLayoutGroup, typography?: NativeTextStyle): Failure | undefined {
    type Timing = CooldownValue | NativeCooldown | undefined;
    const value = node.props.value;
    const source = isBindingRef(value) ? value as ReadonlyRef<Timing | Result<Timing>> : undefined;
    let active = false;
    let cancel: Cancel | undefined;
    const observed = scope.watchEffect(() => {
        const current = source === undefined ? value as Timing : source.value;
        if (isSecret(current)) return;
        let timing: Timing;
        if (typeof current === "object" && current !== null && "ok" in current) {
            if (!current.ok) return current;
            timing = current.value;
        } else timing = current;
        if (isSecret(timing) || readNativeCooldown(timing) === undefined && !usableCooldown(timing)) return;
        if (!canAccessRegion(parent) || !unprotected(parent)) return fail("Deferred cooldown parent is inaccessible or protected");

        const owner = scope.fork();
        const prepared = runUntracked(() => mountElementNow(parent, node, owner, options, group, motion, inherited, flow, typography),
            scope.protect);
        const failure = prepared.ok ? prepared.value : prepared;
        if (failure !== undefined) {
            owner.dispose();
            return failure;
        }
        active = true;
        cancel?.();
    });
    if (!observed.ok) return observed;
    cancel = observed.value;
    if (active) cancel();
}

function mountElement(parent: Frame, node: UIElement, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    motion?: TransitionOptions, inherited?: StyleEnvironment, flow?: NativeLayoutGroup, typography?: NativeTextStyle,
    rootControl?: { unanchored?: boolean; attach(this: void, frame: Frame): void }): Failure | undefined {
    if (node.kind === "cooldown" && node.props.deferMount === true && node.props.ref === undefined
        && options.regionsOnly !== "native-owned" && options.bindings !== "manual"
        && (flow === undefined || node.props.anchor !== undefined || node.props.style?.position === "absolute"
            && node.props.style.mediaStyles === undefined && node.props.style.styleTokens === undefined)
        && canAccessRegion(parent) && unprotected(parent)) {
        return deferCooldown(parent, node, scope, options, group, motion, inherited, flow, typography);
    }
    return mountElementNow(parent, node, scope, options, group, motion, inherited, flow, typography, rootControl);
}

function mountScrollOrSlot(parent: Frame, node: Element<"scrollview"> | Element<"slot">, scope: RuntimeScope,
    options: MountOptions, group: LogicalGroup, motion?: TransitionOptions, environment?: StyleEnvironment,
    flow?: NativeLayoutGroup, typography?: NativeTextStyle, liveStyle?: ReadCssStyle): Failure | undefined {
    switch (node.kind) {
        case "scrollview": {
            const scroll = mountScrollView(parent, scope, node.props, options);
            const paint = createNativePaintState(node.props.style, environment);
            const failure = placeFrame(scroll.frame, parent, node.props, scope, motion, false, flow, paint)
                ?? scroll.failure ?? bindControlPaint(scroll.frame, node.props.style, paint, scope, options, motion, environment, liveStyle);
            if (failure) return failure;
            const logical = mountViewNode(scope, group, "scrollview", scroll.frame, node.props);
            const appearance = inheritTextStyle(typography, node.props.style, environment, paint, undefined, liveStyle);
            const childOptions = childMountOptions(options, scroll.frame, scope, node.props.style, true);
            return mountViewChildren(node.children as NativeChildren, scope, options.initialStages,
                child => mountChild(scroll.content, child, scope, childOptions, logical, undefined, environment, undefined, appearance),
                () => {
                    scroll.notifyVisible();
                    return attachRef(scope, node.props.ref, scroll.frame) ?? finishViewNode(scope, logical, node.props.nodeRef);
                });
        }
        case "slot": {
            const borrowed = options.borrowedSlot?.(parent, node.props.name);
            if (borrowed !== undefined) return bindBorrowedSlot(parent, borrowed, scope, group, node.props, motion !== undefined);
            const widget = options?.slot?.(parent, node.props.name, scope);
            if (widget === undefined) {
                if (node.props.optional === true) return;
                return fail(`No native widget for slot '${node.props.name}'`);
            }
            return place(widget, parent, node.props, scope, motion, flow)
                ?? finishViewNode(scope, mountViewNode(scope, group, "slot", widget, node.props), node.props.nodeRef);
        }
    }
}

function mountElementNow(parent: Frame, node: UIElement, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    motion?: TransitionOptions, inherited?: StyleEnvironment, flow?: NativeLayoutGroup, typography?: NativeTextStyle,
    rootControl?: { unanchored?: boolean; attach(this: void, frame: Frame): void }): Failure | undefined {
    const denied = rejectProtectedElement(node, options);
    if (denied !== undefined) return denied;
    if (options.cssParts && "part" in node.props && node.props.part !== undefined) {
        const part = options.cssParts[node.props.part];
        if (part) {
            const { style } = resolveStyleClasses(part, node.props.style);
            node = { ...node as OwnedRecord<UIElement>, props: { ...node.props as OwnedRecord<typeof node.props>, style } } as UIElement;
        }
    }
    const checkboxSkin = node.kind === "checkbox" ? options.checkboxSkin : undefined;
    const rangeSkin = node.kind === "range" ? options.rangeSkin : undefined;
    const listboxSkin = node.kind === "listbox" ? options.listboxSkin : undefined;
    const inputSkin = node.kind === "editbox" ? options.inputSkin : undefined;
    const styledInput = node.kind === "editbox" && (node.props.unstyled !== true || inputSkin?.unstyled === true) ? inputSkin : undefined;
    const skin = checkboxSkin ?? rangeSkin ?? listboxSkin ?? styledInput;
    if (skin !== undefined && (node.kind === "checkbox" || node.kind === "range" || node.kind === "listbox" || node.kind === "editbox")) {
        const { style } = resolveStyleClasses(skin.control, node.props.style);
        node = { ...node as OwnedRecord<UIElement>, props: { ...node.props as OwnedRecord<typeof node.props>, style } } as UIElement;
    }
    const props = "style" in node.props ? node.props as Pick<Element<"frame">["props"], "style" | "shown" | "opacity"> : undefined;
    let style = props?.style;
    const interactive = hasInteractivePaint(style, node.kind);
    const skinnedHint = inputSkin !== undefined && node.kind === "editbox" && node.props.placeholder !== undefined
        && (node.props.placeholder !== "" || styledInput?.emptyCaption === true);
    const decorated = skin !== undefined || skinnedHint;
    const manualText = options.manualTextBindings;
    const captureText = manualText !== undefined && node.kind === "text" && node.props.part === manualText.part;
    const manualControl = decorated || interactive || captureText
        ? options.manualControl?.(scope, decorated || captureText) : undefined;
    scope = manualControl?.scope ?? scope;
    const theme = (skin ?? (skinnedHint ? inputSkin : undefined))?.defaultTheme;
    const defaults = extendStyleEnvironment(undefined, typeof theme === "function" ? theme(parent, scope, manualControl?.flush) : theme, isSecret);
    const parentEnvironment: StyleEnvironment | undefined = inherited === undefined || defaults === undefined
        ? inherited ?? defaults
        : name => {
            const value = inherited(name);
            return value.ok && value.value === undefined ? defaults(name) : value;
        };
    const environment = "cssVars" in node.props ? extendStyleEnvironment(parentEnvironment, node.props.cssVars, isSecret) : parentEnvironment;
    const media = node.mediaReads !== undefined || needsMedia(style) ? bindViewMedia(node, scope, options) : undefined;
    if (media?.ok === false) return media;
    let liveStyle: ReadCssStyle | undefined;
    if (props && (style?.mediaStyles !== undefined || style?.styleTokens !== undefined)) {
        const prepared = prepareCssStyle(scope, props, environment, node.kind === "frame", media?.value, options.cssContainer, typography?.color);
        if (!prepared.ok) return prepared;
        liveStyle = prepared.value.read;
        style = prepared.value.props.style;
        node = { ...node as OwnedRecord<UIElement>, props: prepared.value.props } as UIElement;
    }
    if (options.cssFlow === true) {
        node = withDefaultDisplay(node);
        style = "style" in node.props ? (node.props as { style?: NativeStyle }).style : style;
        // A block outside any flow (the view root) starts at its parent's top-left corner, as the page's first box does.
        if (node.kind === "frame" && flow === undefined && node.props.anchor === undefined && style?.position !== "absolute") {
            node = { ...node as OwnedRecord<typeof node>, props: { ...node.props as OwnedRecord<typeof node.props>, anchor: { point: "TOPLEFT" } } };
        }
    }
    if (node.kind !== "frame" && node.kind !== "button" && (style?.display === "flex" || style?.display === "grid" || style?.display === "block")) {
        return fail("Layout containers require a native frame or button");
    }
    if (node.kind !== "frame" && style?.overflow === "scroll") {
        return fail("CSS overflow scroll requires a native frame");
    }
    switch (node.kind) {
        case "fragment": {
            return mountViewChildren(node.children as NativeChildren, scope, options.initialStages,
                child => mountChild(parent, child, scope, options, group, motion, environment, flow, typography));
        }
        case "keyedList": {
            const list = mountLogicalGroup(scope, group);
            if (flow !== undefined) return mountLayoutRows(parent, node, scope, flow, options, list, motion, environment, typography);
            const rowOptions = keyedRowMount(node, options);
            return listMount(node, options)(scope, {
                mount: (tree, rowScope) => rowOptions(tree, rowScope, rowMount => {
                    const row = createFrame("Frame", undefined, parent);
                    const rowGroup = mountLogicalGroup(rowScope, list, false);
                    row.Hide();
                    rowScope.onDispose(() => row.Hide());
                    row.SetAllPoints(parent);
                    const failure = mountChild(row, tree, rowScope, rowMount, rowGroup, motion, environment, undefined, typography);
                    return failure ?? ok({ frame: row, logical: rowGroup });
                }),
                order: rows => {
                    orderLogicalRows(list, rows);
                    for (const { frame } of rows as OwnedReadonlyArray<(typeof rows)[number]>) if (!frame.IsShown()) frame.Show();
                },
            });
        }
        case "transition": {
            const child = onlyChild(node);
            return child ? mountChild(parent, child, scope, options, group, node.props, environment, flow, typography)
                : fail("Transition expects exactly one child");
        }
        case "portal":
            return mountPortal(parent, node, scope, options, group, environment, typography);
        case "frame": {
            if (node.props.nativeAuraFollower === true && node.props.secureStateHandler === true) return fail("Aura followers are render-only frames");
            const frame = node.props.nativeAuraFollower === true ? createAuraFollowerFrame(parent)
                : createFrame("Frame", undefined, parent, node.props.secureStateHandler === true ? "SecureHandlerStateTemplate" : undefined);
            rootControl?.attach(frame);
            return bindFrameScale(frame, scope, node.props.nativeScale)
                ?? mountFrame(frame, parent, node, scope, options, group, motion, environment, false, flow, typography, liveStyle);
        }
        case "scrollview":
        case "slot":
            return mountScrollOrSlot(parent, node, scope, options, group, motion, environment, flow, typography, liveStyle);
        case "text": {
            const failure = mountText(parent, node, scope, options, group, motion, environment, flow, typography, liveStyle);
            if (failure === undefined && captureText && manualControl !== undefined) manualText.capture(manualControl.flush);
            return failure;
        }
        case "image":
        case "texture":
            return mountImage(parent, node, scope, options, group, motion, environment, flow, typography, liveStyle);
        case "cooldown":
            return mountCooldown(parent, node, scope, options.regionsOnly === "native-owned", motion, environment, flow);
        case "statusbar": {
            const bar = createFrame("StatusBar", undefined, parent);
            scope.onDispose(() => bar.Hide());
            bar.SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar");
            const paint = createNativePaintState(node.props.style, environment);
            const placed = placeFrame(bar, parent, node.props, scope, motion, false, flow, paint);
            if (placed) return placed;
            const logical = mountViewNode(scope, group, "statusbar", bar, node.props);
            options?.statusbar?.(bar, node.props, scope);
            return bindStatusBar(scope, bar, node.props, options.reduceMotion)
                ?? bindNativeTint(scope, style, paint, options, (r, g, b, a) => bar.SetStatusBarColor(r, g, b, a),
                    () => captureStatusBarTint(bar), motion, environment, liveStyle)
                ?? bindFramePaint(bar, style, paint, scope, options, motion, environment, liveStyle)
                ?? attachRef(scope, node.props.ref, bar)
                ?? bindElementEvents(bar, node.props, scope, options.newEventScope, options.elementEvents, undefined, false, logical, paint)
                ?? finishViewNode(scope, logical, node.props.nodeRef);
        }
        case "button":
            return mountButton(parent, node, scope, options, group, motion, environment, flow, typography, rootControl, liveStyle, manualControl);
        case "editbox":
            return mountEditBox(parent, node, scope, options, group, inputSkin, styledInput, skinnedHint, motion, environment, flow,
                liveStyle, rootControl, manualControl);
        case "checkbox": {
            const { checked, disabled, label, onChange } = node.props;
            const check = createFrame("CheckButton", undefined, parent, "UICheckButtonTemplate");
            const caption = label === undefined || label === "" ? undefined : check.CreateFontString(undefined, "OVERLAY", "GameFontNormal");
            if (caption !== undefined) {
                caption.SetPoint("LEFT", check, "RIGHT", 4, 0);
                caption.SetText(label);
            }
            if (checkboxSkin !== undefined) hideCheckboxArt(check, caption);
            let current = false;
            const paint = createNativePaintState(node.props.style, environment);
            function applyChecked(value: boolean) {
                if (isSecret(value)) return;
                if (current !== value || reveal(check.GetChecked()) !== value) check.SetChecked(value);
                current = value;
                paint?.set("checked", value);
            }
            const failure = placeFrame(check, parent, node.props, scope, motion, false, flow, paint)
                ?? bind(scope, checked, applyChecked) ?? bind(scope, disabled ?? false, value => {
                if (isSecret(value)) return;
                const enabled = !value && onChange !== undefined;
                check.SetEnabled(enabled);
                paint?.set("disabled", !enabled);
            });
            if (failure) return failure;
            if (caption !== undefined) options.checkbox?.(check, caption, node.props, scope);
            if (onChange !== undefined) {
                check.SetScript("OnClick", () => {
                    if (!scope.isActive()) return;
                    const next = reveal(check.GetChecked());
                    if (next === undefined || next === current) return;
                    const changed = scope.protect(() => onChange(next));
                    if (scope.isActive()) {
                        const snapshot = typeof checked === "boolean" ? checked : checked.value;
                        const accepted = typeof snapshot === "boolean" ? reveal(snapshot) : snapshot.ok ? reveal(snapshot.value) : undefined;
                        applyChecked(accepted ?? current);
                    }
                    if (!changed.ok) api.geterrorhandler()(changed.reason);
                });
                scope.onDispose(() => check.SetScript("OnClick", undefined));
            }
            const logical = mountViewNode(scope, group, "checkbox", check, node.props);
            if (checkboxSkin !== undefined) {
                let shownState = reveal(check.GetChecked()) === true;
                const visual = ref(shownState);
                const hooked = hookSecureMethod(check, "SetChecked", native => {
                    const next = reveal(native.GetChecked());
                    if (next === undefined || next === shownState) return;
                    shownState = next;
                    visual.value = next;
                    paint?.set("checked", next);
                    manualControl?.flush();
                }, scope);
                if (!hooked.ok) return hooked;
                const appearance = inheritTextStyle(typography, node.props.style, environment, paint, undefined, liveStyle);
                const art = withReactiveScope(scope, () => checkboxSkin.render(check, visual, manualControl?.flush));
                if (!art.ok) return art;
                // CheckButton uses ButtonScripts even though its stock texture accessors have different types.
                const buttonEvents = check as unknown as FrameMap["Button"];
                return (caption === undefined ? undefined : bindSkinCaption(caption, label ?? "", checkboxSkin.caption, scope, options, environment))
                    ?? mountChild(check, art.value, scope, options, logical, undefined, environment, undefined, appearance)
                    ?? bindFramePaint(check, node.props.style, paint, scope, options, motion, environment, liveStyle)
                    ?? bindElementEvents(check, {}, scope, options.newEventScope, options.elementEvents, buttonEvents, false,
                        logical, interactiveControlPaint(paint, manualControl?.flush), true)
                    ?? finishViewNode(scope, logical, node.props.nodeRef);
            }
            return bindControlPaint(check, node.props.style, paint, scope, options, motion, environment, liveStyle, paint?.usesColor !== true || caption === undefined
                ? undefined : { read: () => caption.GetTextColor(), write: (r, g, b, a) => caption.SetTextColor(r, g, b, a) })
                ?? finishViewNode(scope, logical, node.props.nodeRef);
        }
        case "range": return mountRange(parent, node, scope, options, group, motion, flow, environment, liveStyle, manualControl);
        case "listbox": {
            const { value, disabled, label, items: choices = [], placeholder = label, onChange } = node.props;
            const items = choices as OwnedReadonlyArray<(typeof choices)[number]>;
            const dropdown = createFrame("DropdownButton", undefined, parent, "WowStyle1DropdownTemplate");
            let current: string | undefined;
            const paint = createNativePaintState(node.props.style, environment);
            const failure = placeFrame(dropdown, parent, node.props, scope, motion, false, flow, paint)
                ?? bind(scope, disabled ?? false, next => {
                    if (isSecret(next)) return;
                    const enabled = !next && onChange !== undefined;
                    dropdown.SetEnabled(enabled);
                    paint?.set("disabled", !enabled);
                });
            if (failure) return failure;
            const art = listboxSkin === undefined ? undefined : prepareDropdownArt(dropdown, scope);
            if (art?.ok === false) return art;
            options?.listbox?.(dropdown, node.props, scope);
            dropdown.SetupMenu((_, menu) => {
                for (const { key, label } of items) menu.CreateRadio(label, () => current === key, () => {
                    if (scope.isActive() && dropdown.IsEnabled() && current !== key) onChange?.(key);
                });
            });
            scope.onDispose(() => dropdown.SetupMenu(() => {}));
            const selection = bind(scope, value, next => {
                if (isSecret(next)) return;
                current = next;
                dropdown.SetDefaultText(items.find(item => item.key === next)?.label ?? placeholder);
                dropdown.GenerateMenu();
            });
            if (selection !== undefined) return selection;
            const logical = mountViewNode(scope, group, "listbox", dropdown, node.props);
            if (listboxSkin !== undefined && art?.ok === true) {
                const visual = withReactiveScope(scope, listboxSkin.render);
                if (!visual.ok) return visual;
                const { caption, onTextPaint } = art.value;
                return (caption === undefined ? undefined : bindSkinCaption(caption, label, listboxSkin.caption, scope,
                    options, environment, { parent: dropdown, onTextPaint }))
                    ?? mountChild(dropdown, visual.value, scope, options, logical, undefined, environment)
                    ?? bindFramePaint(dropdown, node.props.style, paint, scope, options, motion, environment, liveStyle)
                    ?? bindElementEvents(dropdown, {}, scope, options.newEventScope, options.elementEvents, dropdown, false,
                        logical, interactiveControlPaint(paint, manualControl?.flush), true)
                    ?? finishViewNode(scope, logical, node.props.nodeRef);
            }
            return bindControlPaint(dropdown, node.props.style, paint, scope, options, motion, environment, liveStyle)
                ?? finishViewNode(scope, logical, node.props.nodeRef);
        }
        default:
            return fail(`Cannot mount '${node.kind}' inside a native frame`);
    }
}

function mountLayoutRows(parent: Frame, node: Element<"keyedList">, scope: RuntimeScope, flow: NativeLayoutGroup,
    options: MountOptions, logical: LogicalGroup, motion?: TransitionOptions, environment?: StyleEnvironment,
    typography?: NativeTextStyle): Failure | undefined {
    const list = { rows: [] as readonly NativeLayoutItem[] };
    flow.children.push(list);
    scope.onDispose(() => {
        const index = flow.children.indexOf(list);
        if (index >= 0) flow.children.splice(index, 1);
        flow.enqueue(flow.owner);
    });
    const rowOptions = keyedRowMount(node, options);
    return listMount(node, options)(scope, {
        mount: (tree, rowScope) => rowOptions<{ item?: NativeLayoutItem; logical: LogicalGroup }>(tree, rowScope, rowMount => {
            const row = mountLogicalGroup(rowScope, logical, false);
            if (tree.kind === "frame" && motion === undefined && isAbsoluteFill(tree.props) && flowContainer(tree.props.style?.display)
                && tree.props.style?.mediaStyles === undefined && tree.props.style?.styleTokens === undefined) {
                const failure = mountChild(parent, tree, rowScope, rowMount, row, motion, environment, undefined, typography, {
                    attach: frame => { rowScope.onDispose(() => frame.Hide()); },
                });
                return failure ?? ok({ logical: row });
            }
            if ((tree.kind === "frame" || tree.kind === "button" && tree.props.secureAction === undefined
                && tree.props.secureActionSlot === undefined && tree.props.secureClickTarget === undefined && tree.props.secureMacro === undefined && tree.props.secureUnit === undefined)
                && tree.props.directKeyedLayout === true && tree.props.anchor === undefined && tree.props.style?.position !== "absolute"
                && tree.props.style?.mediaStyles === undefined && tree.props.style?.styleTokens === undefined) {
                // Keep the item detached until the keyed reconciler publishes its order.
                const detached: NativeLayoutGroup = {
                    children: ownedArray(), owner: flow.owner, enqueue: flow.enqueue, visibility: flow.visibility, textMeasure: flow.textMeasure,
                };
                const failure = mountChild(parent, tree, rowScope, rowMount, row, motion, environment, detached, typography);
                if (failure !== undefined) return failure;
                const item = detached.children[0];
                return item instanceof NativeLayoutItem ? ok({ item, logical: row }) : fail("Direct keyed row did not attach to its layout");
            }
            const frame = createFrame("Frame", undefined, parent);
            const style = "style" in tree.props ? tree.props.style : undefined;
            if (style && "position" in style && style.position === "absolute") {
                frame.SetAllPoints(parent);
                rowScope.onDispose(() => frame.Hide());
                const failure = mountChild(frame, tree, rowScope, rowMount, row, motion, environment, undefined, typography);
                return failure ?? ok({ logical: row });
            }
            const gridColumn = style && "gridColumn" in style ? style.gridColumn : undefined;
            const gridRow = style && "gridRow" in style ? style.gridRow : undefined;
            const gridArea = style && "gridArea" in style ? style.gridArea : undefined;
            const order = style && "order" in style ? style.order : undefined;
            const item = attachLayoutItem(flow, frame, parent, { style: { display: "flex", flexDirection: "column", gridColumn, gridRow, gridArea, order } },
                rowScope, true, undefined, true);
            if (!item.ok) return item;
            const failure = mountChild(frame, tree, rowScope, rowMount, row, motion, environment, item.value.group, typography);
            return failure ?? ok({ item: item.value, logical: row });
        }),
        order: rows => {
            orderLogicalRows(logical, rows);
            const items: NativeLayoutItem[] = [];
            for (const { item } of rows as OwnedReadonlyArray<(typeof rows)[number]>) if (item !== undefined) items.push(item);
            list.rows = items;
            flow.enqueue(flow.owner);
        },
    });
}

function manualImageSize(scope: RuntimeScope, src: Element<"image">["props"]["src"],
    width: Binding<number | "auto"> | undefined,
    height: Binding<number | "auto"> | undefined,
    fillsWidth: boolean, fillsHeight: boolean, allowZero: boolean, limits?: (this: void) => Result<ImageSizeLimits>) {
    // Independent dimensions need validation but no shared computation to resolve the intrinsic ratio.
    const direct = limits === undefined && src.width === undefined && src.height === undefined && typeof width === "object" && typeof height === "object";
    const size = direct ? { width, height } : bindImageSize(scope, src, width, height, limits);
    const validationScope = direct ? undefined : scope;
    const w = fillsWidth ? ok(undefined) : positiveImageDimension(validationScope, size.width, allowZero);
    if (!w.ok) return w;
    const h = fillsHeight ? ok(undefined) : positiveImageDimension(validationScope, size.height, allowZero);
    return h.ok ? ok({ width: w.value, height: h.value }) : h;
}

function manualBindings(scope: RuntimeScope) {
    type Batches = OwnedReadonlyArray<OwnedSet<Job>>;
    const effects = ownedSet<Job>();
    const localBatches = ownedMap<RuntimeScope, Batches>();
    let flushing = false;
    // Keep host commits in mount order and let an interaction refresh only its control subtree.
    function bindingScope(batches?: Batches): RuntimeScope {
        function watchEffect(this: void, effect: Job): Result<Cancel> {
            const first = scope.protect(effect);
            if (!first.ok) return first;
            if (first.value) return first.value;
            effects.add(effect);
            if (batches !== undefined) for (const batch of batches) batch.add(effect);
            return ok(() => {
                effects.delete(effect);
                if (batches !== undefined) for (const batch of batches) batch.delete(effect);
            });
        }
        return scopeWith(scope, {
            watchEffect,
            // Bindings register through bindEffect; manual mode captures them like any other effect.
            bindEffect(this: void, effect: Job | BindingState) {
                const registered = watchEffect(typeof effect === "function" ? effect : bindingJob(effect));
                return registered.ok ? undefined : registered;
            },
        });
    }
    const owner = bindingScope();
    scope.onDispose(() => effects.clear());

    function flush(batch: OwnedSet<Job> = effects) {
        if (flushing || !scope.isActive()) return ok(undefined);
        flushing = true;
        const result = scope.protect(() => {
            for (const effect of batch) {
                const failure = effect();
                if (failure) return failure;
            }
        });
        flushing = false;
        return result.ok ? result.value ?? ok(undefined) : result;
    }

    function control(parent: RuntimeScope, nested: boolean): { scope: RuntimeScope; flush(this: void): ReturnType<typeof flush> } | undefined {
        const ancestors = nested ? localBatches.get(parent) : undefined;
        if (parent !== owner && ancestors === undefined) return;
        const local = ownedSet<Job>();
        // A parent interaction still paints its full subtree. A nested check can flush just its own art.
        const batches = (ancestors === undefined ? [local] : [...ancestors, local]) as unknown as Batches;
        const bindings = bindingScope(batches);
        localBatches.set(bindings, batches);
        scope.onDispose(() => { localBatches.delete(bindings); local.clear(); });
        return { scope: bindings, flush: () => flush(local) };
    }

    return { scope: owner, flush: () => flush(), control };
}

const noArtworkSubscription = ok<Cancel>(() => {});

/** Aura artwork is initialized once, then its native owner updates it. Keep cleanup for refs and host callbacks. */
function artworkBindings(scope: RuntimeScope): RuntimeScope {
    function bindEffect(this: void, effect: Job | BindingState): Failure | undefined {
        if (!scope.isActive()) return fail("The reactive scope has been disposed");
        const applied = typeof effect === "function" ? runUntracked(effect, scope.protect) : snapshotBinding(effect, scope.protect);
        if (!applied.ok) return applied;
        if (applied.value !== undefined) return applied.value;
    }
    return scopeWith(scope, {
        bindEffect,
        watchEffect(effect) { return bindEffect(effect) ?? noArtworkSubscription; },
    });
}

/** Mount decorative art on a host-owned horizontal slider. The host owns the native input. */
export function mountNativeRangeArt(this: void, slider: FrameMap["Slider"], owner: RuntimeScope, thumbSize: number,
    render: NativeRangeSkin["render"], options?: NativeRangeArtOptions) {
    const scope = owner.fork();
    if (!scope.isActive()) return fail("The reactive scope has been disposed");
    const manual = options?.bindings === "manual" ? manualBindings(scope) : undefined;
    const bindings = manual?.scope ?? scope;
    const result = scope.protect(() => {
        const mountedOptions: MountOptions = { ...options as OwnedRecord<NativeRangeArtOptions> | undefined, newEventScope: () => scope.fork() };
        const theme = rootStyleEnvironment(options?.theme);
        const art = mountRangeArtView(slider, thumbSize, render, bindings, mountedOptions, { scope: bindings }, theme);
        if (!art.ok) return art;
        const failure = art.value.installThumb();
        return failure ?? ok({ dispose: scope.dispose, flushBindings: manual?.flush });
    });
    const mounted = result.ok ? result.value : result;
    if (!mounted.ok) scope.dispose();
    return mounted;
}

function rootStyleEnvironment(theme?: StyleVariables): StyleEnvironment | undefined {
    const defaults = addonManifest()?.styleVariables;
    const variables = defaults === undefined ? theme : theme === undefined ? defaults
        : { ...defaults as OwnedRecord<StyleVariables>, ...theme as OwnedRecord<StyleVariables> };
    return extendStyleEnvironment(undefined, variables, isSecret);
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

function createRootFrame(parent: FrameParent, scope: RuntimeScope, backdrop?: NativeViewOptions["rootBackdrop"],
    secureStateHandler = false): Frame {
    const template = secureStateHandler ? backdrop === undefined ? "SecureHandlerStateTemplate" : "BackdropTemplate,SecureHandlerStateTemplate"
        : backdrop === undefined ? undefined : "BackdropTemplate";
    const frame = createFrame("Frame", backdrop?.name, parent, template);
    scope.onDispose(() => frame.Hide());
    return frame;
}

function createLayeredRoot(parent: FrameParent, scope: RuntimeScope, { strata, level }: NativeRootLayer,
    backdrop?: NativeViewOptions["rootBackdrop"], secureStateHandler = false): Result<Frame> {
    const created = protect(() => {
        if (!accessibleLayerRegion(parent)) return fail("Native root parent is inaccessible");
        const inCombat = reveal(api.InCombatLockdown());
        if (typeof inCombat !== "boolean") return fail("Combat lockdown is unreadable");
        if (inCombat && !unprotected(parent)) return fail("Cannot layer a native root under a protected parent in combat");

        const frame = createRootFrame(parent, scope, backdrop, secureStateHandler);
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

function isNativeRegionTree(tree: UIElement, nativeOwned: boolean, passive = false): boolean {
    const children = tree.children as NativeChildren;
    if (tree.kind === "fragment") return children.every(child => isNativeRegionTree(child, nativeOwned, passive));
    if (nativeOwned && tree.kind === "cooldown") return tree.props.value === undefined && children.length === 0;
    if (nativeOwned && tree.kind === "frame") {
        const props = tree.props;
        return props.secureStateHandler !== true && props.nativeAuraFollower !== true && !hasElementInput(props)
            && children.every(child => isNativeRegionTree(child, true, passive));
    }
    return (tree.kind === "text" || tree.kind === "image" || tree.kind === "texture") && children.length === 0
        && (!passive || !hasElementInput(tree.props));
}

function artworkNeedsLiveMount(tree: UIElement): boolean {
    if (tree.mediaReads !== undefined || "nodeRef" in tree.props && tree.props.nodeRef !== undefined
        || "style" in tree.props && tree.props.style?.mediaStyles !== undefined) return true;
    for (const child of tree.children as NativeChildren) if (artworkNeedsLiveMount(child)) return true;
    return false;
}

function commitInitialLayout(initial: ReturnType<typeof initialLayoutQueue>) {
    const result = protect(() => {
        for (;;) {
            const step = initial.step();
            if (step !== true) return step;
        }
    });
    initial.stop();
    return result.ok ? result.value : result;
}

/** Mount a WoW frame tree, an unstyled control, or scoped regions on a borrowed frame. */
export function mountNative(parent: FrameParent, runtime: Runtime, render: (this: void, scope: RuntimeScope) => UIElement,
    options?: NativeViewOptions) {
    return mountNativeView(parent, runtime, render, options);
}

/** @internal Initialize native-owned aura art without retaining observers for its initial writes. */
export function mountNativeArtwork(this: void, parent: FrameParent, runtime: Runtime,
    render: (this: void, scope: RuntimeScope) => UIElement, options?: Omit<NativeViewOptions, "bindings" | "regionsOnly">,
    prepared?: { tree?: UIElement }) {
    return mountNativeView(parent, runtime, render, { ...options as OwnedRecord<NativeViewOptions> | undefined, regionsOnly: "native-owned" },
        prepared ?? true);
}

function mountNativeView(parent: FrameParent, runtime: Runtime, render: (this: void, scope: RuntimeScope) => UIElement,
    options?: NativeViewOptions, snapshotArtwork: boolean | { tree?: UIElement } = false) {
    if (options?.unprotectedOnly === true && options.regionsOnly) return fail("Combat-updating views require an owned root");
    const requestedLayer = options?.rootLayer;
    const checkedLayer = requestedLayer === undefined ? undefined : readRootLayer(requestedLayer);
    if (checkedLayer?.ok === false) return checkedLayer;
    const layer = checkedLayer?.value;
    const scope = runtime.scope();
    const manual = options?.bindings === "manual" ? manualBindings(scope) : undefined;
    const complete = options?.completeStagedMount;
    const initial = complete !== undefined || options?.initialLayout === "sync" ? initialLayoutQueue() : undefined;
    const initialStages = complete === undefined || initial === undefined ? undefined : stageInitialView(scope, initial, complete);
    let mountedTree = false;
    const result = withReactiveScope(scope, () => {
        const prepared = typeof snapshotArtwork === "object" ? snapshotArtwork : undefined;
        const cached = prepared?.tree;
        const mark = cached === undefined ? markMediaReads() : 0;
        let tree = cached ?? attachMediaReads(render(scope), mark);
        const mountedOptions: MountOptions = { ...options as OwnedRecord<NativeViewOptions> | undefined,
            newEventScope: () => runtime.scope(), stageInitialLayout: initial?.stage, initialStages };
        if (manual !== undefined) mountedOptions.manualControl = (owner, nested) => {
            const control = manual.control(owner, nested);
            if (control === undefined) return;
            return { scope: control.scope, flush: () => {
                if (!mountedTree) return;
                const flushed = control.flush();
                if (!flushed.ok) api.geterrorhandler()(flushed.reason);
            } };
        };
        const owner = manual?.scope ?? scope;
        if (options?.regionsOnly) {
            if (layer !== undefined || options.rootScale !== undefined || options.rootBackdrop !== undefined) {
                return fail("Native root layer, scale and backdrop require a frame root");
            }
            const nativeOwned = options.regionsOnly === "native-owned";
            if (cached === undefined && !isNativeRegionTree(tree, nativeOwned)) return fail(nativeOwned
                ? "Native-owned region mounts require passive artwork"
                : "Native region mounts accept only text, images and fragments");
            if (!accessibleLayerRegion(parent)) return fail("Native region mounts require an accessible frame parent");
            const frame = parent as Frame;
            if (typeof frame.CreateTexture !== "function" || typeof frame.CreateFontString !== "function") {
                return fail("Native region mounts require a frame parent");
            }
            const theme = rootStyleEnvironment(options.theme);
            let bindings = owner;
            if (snapshotArtwork && (tree.kind !== "fragment" || (tree.children as NativeChildren).length !== 0)
                && options.frame === undefined && options.text === undefined && (cached !== undefined || !artworkNeedsLiveMount(tree))) {
                bindings = artworkBindings(owner);
                mountedOptions.skipArtworkNodes = true;
            }
            const failure = mountChild(frame, tree, bindings, mountedOptions, { scope: bindings }, undefined, theme);
            if (failure !== undefined) return failure;
            // Keep the passive description only. Regions and snapshots belong to each native button.
            if (prepared !== undefined && mountedOptions.skipArtworkNodes && cached === undefined) prepared.tree = tree;
            mountedTree = true;
            return ok({ frame, dispose: scope.dispose, flushBindings: manual?.flush });
        }
        let motion: TransitionOptions | undefined;
        while (tree.kind === "transition" || tree.kind === "fragment") {
            if (tree.mediaReads !== undefined) {
                const media = bindViewMedia(tree, owner, mountedOptions);
                if (!media.ok) return media;
            }
            if (tree.kind === "transition") motion = tree.props;
            const children = tree.children as NativeChildren;
            const child = children.length === 1 ? children[0] : undefined;
            if (!child) return fail("A native view must return one root frame");
            tree = child;
        }
        const denied = rejectProtectedElement(tree, options);
        if (denied !== undefined) return denied;
        if ((tree.kind === "button" || tree.kind === "editbox") && tree.props.unstyled === true) {
            const kind = tree.kind === "button" ? "button" : "edit box";
            const button: HostedButton | undefined = tree.kind === "button" ? tree : undefined;
            const host = button?.buttonRoot;
            if ((layer !== undefined && host === undefined) || options?.rootScale !== undefined) {
                return fail("Native root layer and scale require a frame root");
            }
            if (options?.rootBackdrop !== undefined) return fail("Native root backdrop requires a frame root");
            const target = host === undefined ? parent : host.parent();
            if (tree.kind === "button" && host?.tooltip !== undefined && tree.props.tooltip !== undefined && mountedOptions.elementEvents?.tooltip === undefined) {
                mountedOptions.elementEvents = { ...mountedOptions.elementEvents as OwnedRecord<NativeElementEventHost> | undefined, tooltip: host.tooltip() };
            }
            if (target === undefined || !accessibleLayerRegion(target)) return fail(`Native root ${kind} requires an accessible frame parent`);
            let frame: Frame | undefined;
            const theme = rootStyleEnvironment(options?.theme);
            const failure = mountChild(target as Frame, tree, owner, mountedOptions, { scope: owner }, motion, theme, undefined, undefined, {
                unanchored: host !== undefined || options?.unanchoredRoot,
                attach(this: void, control: Frame) {
                    frame = control;
                    scope.onDispose(() => control.Hide());
                    if (layer !== undefined) {
                        control.SetFrameStrata(layer.strata);
                        if (layer.level !== undefined) control.SetFrameLevel(layer.level);
                    }
                },
            });
            if (failure !== undefined) return failure;
            if (frame === undefined) return fail(`Native root ${kind} was not mounted`);
            mountedTree = true;
            return ok({ frame, dispose: scope.dispose, flushBindings: manual?.flush });
        }
        if (tree.kind !== "frame") return fail("A native view must return a frame");
        let frame: Frame;
        if (layer === undefined) {
            frame = createRootFrame(parent, scope, options?.rootBackdrop, tree.props.secureStateHandler);
        } else {
            const created = createLayeredRoot(parent, scope, layer, options?.rootBackdrop, tree.props.secureStateHandler);
            if (!created.ok) return created;
            frame = created.value;
        }
        const rootScale = options?.rootScale;
        const scaleFailure = bindFrameScale(frame, rootScale === undefined ? owner : scope, rootScale ?? tree.props.nativeScale);
        if (scaleFailure !== undefined) return scaleFailure;
        const theme = extendStyleEnvironment(rootStyleEnvironment(options?.theme), tree.props.cssVars, isSecret);
        const media = tree.mediaReads !== undefined || needsMedia(tree.props.style)
            ? bindViewMedia(tree, owner, mountedOptions) : undefined;
        if (media?.ok === false) return media;
        let liveStyle: ReadCssStyle | undefined;
        if (tree.props.style?.mediaStyles !== undefined || tree.props.style?.styleTokens !== undefined && theme !== undefined) {
            const styled = prepareCssStyle(owner, tree.props, theme, true, media?.value, mountedOptions.cssContainer);
            if (!styled.ok) return styled;
            tree = { ...tree as OwnedRecord<typeof tree>, props: styled.value.props };
            liveStyle = styled.value.read;
        }
        const failure = mountFrame(frame, parent, tree, owner, mountedOptions, { scope: owner }, motion, theme,
            layer?.level !== undefined, undefined, undefined, liveStyle, options?.unanchoredRoot);
        if (failure) return failure;
        mountedTree = true;
        return ok({ frame, dispose: scope.dispose, flushBindings: manual?.flush });
    });
    let mounted = result.ok ? result.value : result;
    if (mounted.ok && initialStages !== undefined) initialStages.start();
    else if (mounted.ok && initial !== undefined) mounted = commitInitialLayout(initial) ?? mounted;
    if (!mounted.ok) protect(scope.dispose);
    return mounted;
}
