import type { Anchor, Binding, NativeStyle, ReadonlyRef, RuntimeScope, StyleClass, TransitionOptions } from "../src";
import { bindValue } from "../src/bindings";
import type { LayoutLength } from "../src/layout-length";
import type { CssTokenRecipe } from "../src/css-v1";
import { type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { ref } from "../src/reactivity";
import { fail, type Failure } from "../src/result";
import { resolveStyleClasses } from "../src/style-classes";
import type { StyleState } from "../src/style-states";
import { resolveStyleValue, styleValue, type StyleEnvironment } from "../src/style-variables";
import { type FontString, type FrameParent } from "./frames";
import { bindAbsolutePosition, placeAbsoluteArtwork, type NativeEndTarget, type NativeStartTarget } from "./absolute-position";
import { prepareCssStyle, type ReadCssStyle } from "./css-style";
import { bindCssSizes } from "./css-size";
import { readCssColor } from "./css-color";
import { bindTextColor, bindTextTypography, inheritTextStyle } from "./css-text";
import { hasCssSurface, mountCssSurface } from "./css-box";
import { mountDecorations } from "./css-decorations";
import { maximumFrameLevel } from "./frame-layer";
import { bindElementEvents } from "./element-events";
import { isSecret, reveal } from "./native";
import { cssMotion } from "./css-motion";
import { attachLayoutItem, NativeLayoutItem } from "./layout-view";
import { bindStatePaint, type ButtonPaintTiming, type NativePaintState, type NativeStateColor } from "./state-paint";
import { type FlexNode } from "../src/flex-layout";
import {
    type ManualControlBindings, type Region, type Frame, type Layout, type LayoutParent,
    type MountOptions, type NativeViewOptions,
} from "./view";

declare function rawequal(this: void, left: unknown, right: unknown): boolean;

export function interactiveControlPaint(paint: NativePaintState | undefined, flush?: ManualControlBindings["flush"],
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

export const sameReadable = (previous: unknown, current: unknown) => !isSecret(previous) && !isSecret(current) && previous === current;

export function bind<T extends string | boolean | LayoutLength | Anchor | undefined>(scope: RuntimeScope, value: Binding<T>,
    apply: (this: void, value: T) => void, validate?: (this: void, value: T) => Failure | undefined) {
    return bindValue(scope, value, apply, sameReadable, validate);
}

/** Bind through a shared apply function that receives its native object as the target: no closure per element. */
export function bindOn<T extends string | boolean | LayoutLength | Anchor | undefined, Target>(scope: RuntimeScope, value: Binding<T>,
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

export function placeFrame(frame: Region & Pick<Frame, "SetFrameLevel">, parent: FrameParent, props: Layout,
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

export function place(region: Region, parent: FrameParent, props: Layout, scope: RuntimeScope, motion?: TransitionOptions,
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

export function bindColor(scope: RuntimeScope, color: Binding<string>, environment: StyleEnvironment | undefined,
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

export function mediaPaint(style: NativeStyle | undefined, field: "color" | "backgroundColor"): style is NativeStyle {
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

export function bindFramePaint(frame: Frame, style: Layout["style"], paint: NativePaintState | undefined, scope: RuntimeScope,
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

export function bindControlPaint(frame: Frame, style: Layout["style"], paint: NativePaintState | undefined, scope: RuntimeScope, options: MountOptions,
    motion?: TransitionOptions, environment?: StyleEnvironment, liveStyle?: ReadCssStyle, color?: NativeStateColor) {
    const mounted = bindFramePaint(frame, style, paint, scope, options, motion, environment, liveStyle, color);
    if (mounted !== undefined || paint === undefined) return mounted;
    return bindElementEvents(frame, {}, scope, options.newEventScope, options.elementEvents, undefined, true, undefined, paint);
}

export function hideStockControlArt(control: Frame, caption?: FontString) {
    for (const raw of [...control.GetRegions(), ...control.GetChildren()]) {
        const region = reveal(raw) as Pick<Frame, "Hide"> | undefined;
        if (region !== undefined && region !== caption) region.Hide();
    }
}

export function bindSkinCaption(caption: FontString, label: string, style: StyleClass, scope: RuntimeScope,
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
