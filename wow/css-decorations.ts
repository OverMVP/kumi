import { resolveCssTokens } from "../src/css-tokens";
import { resolveStyleValue, type StyleEnvironment } from "../src/style-variables";
import { prepareCssStyle } from "./css-style";
import { createBackgroundPainter } from "./css-background-image";
import type { CssSlice } from "../src/css-v1";
import type { NativeStyle } from "../src/elements";
import { resolveLayoutLength } from "../src/layout-length";
import { fail, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { cssTexturePath } from "./css-background-image";
import { readCssColor } from "./css-color";
import type { ReadCssStyle } from "./css-style";
import type { Frame, Texture } from "./frames";
import { api } from "./native";
import type { NativePaintState } from "./state-paint";

function layer(scope: RuntimeScope, frame: Frame, behind = false) {
    const texture = frame.CreateTexture(undefined, behind ? "BACKGROUND" : "OVERLAY", undefined, behind ? -8 : 6);
    scope.onDispose(() => texture.Hide());
    texture.SetSnapToPixelGrid?.(true);
    texture.SetTexelSnappingBias?.(0);
    return texture;
}

function sliced(scope: RuntimeScope, frame: Frame, asset: CssSlice, pad: number, behind: boolean, read?: (this: void) => string | undefined) {
    const texture = layer(scope, frame, behind);
    if (texture.SetTexture(cssTexturePath(asset.path)) === false) return fail("Cannot load CSS slice " + asset.path);
    texture.SetTextureSliceMargins(asset.slice, asset.slice, asset.slice, asset.slice);
    texture.SetTextureSliceMode(api.Enum.UITextureSliceMode.Stretched);
    if (pad === 0) texture.SetAllPoints(frame);
    else {
        texture.SetPoint("TOPLEFT", frame, "TOPLEFT", -pad, pad);
        texture.SetPoint("BOTTOMRIGHT", frame, "BOTTOMRIGHT", pad, -pad);
    }
    if (read === undefined) return;
    let previous: string | undefined;
    const painted = scope.watchEffect(() => {
        const color = read();
        if (previous === color) return;
        const tint = color === undefined ? undefined : readCssColor(color);
        if (!tint) return fail("Invalid sliced decoration color");
        texture.SetVertexColor(...tint);
        previous = color;
    });
    if (!painted.ok) return painted;
}

function solidEdge(scope: RuntimeScope, frame: Frame) {
    const edge = layer(scope, frame);
    edge.SetColorTexture(1, 1, 1, 1);
    return edge;
}

function edgeRect(texture: Texture, frame: Frame, start: "TOPLEFT" | "BOTTOMLEFT" | "TOPRIGHT",
    end: "TOPRIGHT" | "BOTTOMRIGHT" | "BOTTOMLEFT", x: number, y: number, right: number, bottom: number) {
    texture.ClearAllPoints();
    texture.SetPoint("TOPLEFT", frame, start, x, y);
    texture.SetPoint("BOTTOMRIGHT", frame, end, right, bottom);
}

// Target changes only recolor the four retained strips unless the selected thickness also changed.
function outline(scope: RuntimeScope, frame: Frame, read: ReadCssStyle) {
    const top = solidEdge(scope, frame), bottom = solidEdge(scope, frame);
    const left = solidEdge(scope, frame), right = solidEdge(scope, frame);
    let previousWidth: number | undefined, previousPad: number | undefined, previousColor: string | undefined;
    const painted = scope.watchEffect(() => {
        const style = read();
        const { color, width } = style.outline!;
        const pad = width + (resolveLayoutLength(style.outlineOffset, undefined, true) ?? 0);
        if (width !== previousWidth || pad !== previousPad) {
            const inner = pad - width;
            edgeRect(top, frame, "TOPLEFT", "TOPRIGHT", -pad, pad, pad, inner);
            edgeRect(bottom, frame, "BOTTOMLEFT", "BOTTOMRIGHT", -pad, -inner, pad, -pad);
            edgeRect(left, frame, "TOPLEFT", "BOTTOMLEFT", -pad, inner, -inner, -inner);
            edgeRect(right, frame, "TOPRIGHT", "BOTTOMRIGHT", inner, inner, pad, -inner);
            previousWidth = width;
            previousPad = pad;
        }
        if (color === previousColor) return;
        const tint = readCssColor(color);
        if (!tint) return fail("Invalid outline color");
        top.SetVertexColor(...tint);
        bottom.SetVertexColor(...tint);
        left.SetVertexColor(...tint);
        right.SetVertexColor(...tint);
        previousColor = color;
    });
    if (!painted.ok) return painted;
}

type Place = (this: void, texture: Texture, frame: Frame, props: { style: NativeStyle }, scope: RuntimeScope) => Failure | undefined;

function mountDecoration(frame: Frame, style: NativeStyle, after: boolean, scope: RuntimeScope, environment: StyleEnvironment | undefined, place: Place) {
    const texture = frame.CreateTexture(undefined, after ? "OVERLAY" : "ARTWORK", undefined, after ? 5 : -7);
    scope.onDispose(() => texture.Hide());
    const prepared = prepareCssStyle(scope, { style }, environment);
    if (!prepared.ok) return prepared;
    const placed = place(texture, frame, prepared.value.props, scope);
    if (placed) return placed;
    const image = style.backgroundImage && createBackgroundPainter(texture, visible => texture.SetShown(visible), environment);
    function paint() {
        const resolved = resolveCssTokens(style, environment);
        if (!resolved.ok) return resolved;
        if (image) {
            const result = image(resolved.value.backgroundImage);
            return result.ok ? undefined : result;
        }
        const color = resolveStyleValue(resolved.value.backgroundColor!, environment);
        if (!color.ok) return color;
        const rgba = color.value === undefined ? undefined : readCssColor(color.value);
        if (!rgba) return fail("Invalid CSS decoration color");
        texture.SetColorTexture(...rgba);
    }
    if (!environment && !style.styleTokens) return paint();
    const effect = scope.watchEffect(paint);
    return effect.ok ? undefined : effect;
}

export function mountDecorations(scope: RuntimeScope, frame: Frame, style: NativeStyle, live?: ReadCssStyle,
    paint?: NativePaintState, environment?: StyleEnvironment, place?: Place): Failure | undefined {
    if (style.before || style.after) {
        if (!place) return fail("CSS decorations require native layout");
        const failure = (style.before && mountDecoration(frame, style.before, false, scope, environment, place))
            ?? (style.after && mountDecoration(frame, style.after, true, scope, environment, place));
        if (failure) return failure;
    }
    const read = live ?? (() => style);
    if (style.boxShadow) {
        const shadow = style.boxShadow;
        const failure = sliced(scope, frame, shadow.image, shadow.pad, true, () => read().boxShadow?.color);
        if (failure) return failure;
    }
    if (style.borderImage) {
        const failure = sliced(scope, frame, style.borderImage, 0, false);
        if (failure) return failure;
    } else if (style.cornerStroke) {
        const failure = sliced(scope, frame, style.cornerStroke, 0, false, () => {
            const current = paint?.usesBorderColor ? paint.evaluate() : undefined;
            return (current?.ok ? current.value.borderColor : undefined) ?? read().border?.top?.color;
        });
        if (failure) return failure;
    }
    if (style.outline) {
        if (!style.outline.image) return outline(scope, frame, read);
        const pad = style.outline.width + (resolveLayoutLength(style.outlineOffset, undefined, true) ?? 0);
        return sliced(scope, frame, style.outline.image, pad, false, () => read().outline?.color);
    }
}
