import { cssRoundedTextures, useLogicalSlices } from "./css-rounded";
import { bindingComputed } from "../src/reactivity";
import type { Element, NativeStyle } from "../src/elements";
import type { OwnedRecord } from "../src/owned-collections";
import { ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { StyleEnvironment } from "../src/style-variables";
import { createFrame, type Frame, type FrameParent } from "./frames";
import { borderInsets, createCssSurface, type CssSurface, type CssSurfaceOptions } from "./css-surfaces";
import type { ReadCssStyle } from "./css-style";
import { hookScript } from "./native-hooks";
import { api, reveal } from "./native";
import { mountLayoutRoot, readLayoutValue, type NativeLayoutGroup, type StageInitialLayout } from "./layout-view";
import { physicalPixel, watchDisplayMetrics } from "./pixel";
import { createProtectedLayoutUpdate } from "./protected-layout";
import { mountScrollView, type ScrollViewHost } from "./scroll-view";
import type { NativePaintState } from "./state-paint";

type FrameProps = Element<"frame">["props"];
type Inset = readonly [top: number, right: number, bottom: number, left: number];
type Content = { readonly frame: Frame; readonly layout?: NativeLayoutGroup };

export function hasCssSurface(this: void, style: NativeStyle, paint?: NativePaintState): boolean {
    return style.border !== undefined || style.backgroundImage !== undefined || paint?.usesBackgroundImage === true
        || ((style.borderRadius !== undefined || style.cornerMask !== undefined) && (style.backgroundColor !== undefined || paint?.usesBackgroundColor === true));
}

export function mountCssSurface(this: void, scope: RuntimeScope, frame: Frame, style: NativeStyle, paint: NativePaintState | undefined,
    rounded: CssSurfaceOptions["rounded"], environment?: StyleEnvironment, live?: ReadCssStyle, nativeRoundedArt?: true): Result<CssSurface> {
    const image = style.backgroundImage !== undefined || paint?.usesBackgroundImage === true;
    if (rounded === undefined && style.roundedAssets !== undefined) {
        rounded = cssRoundedTextures(style.roundedAssets);
        if (!image && useLogicalSlices(style)) nativeRoundedArt = true;
    }
    const radius = nativeRoundedArt !== true && live === undefined ? reveal(style.borderRadius) : undefined;
    const fixedRadius = typeof radius === "number" && Number.isFinite(radius) && radius >= 0 ? radius : undefined;
    const fixedFillRadius = !image && rounded?.applyExactFill !== undefined && style.border === undefined && fixedRadius !== 0
        ? fixedRadius : undefined;
    const separateEdge = style.cornerStroke !== undefined || style.borderImage !== undefined;
    const fixedBorderRadius = rounded?.borderOutline !== undefined && style.border !== undefined && !separateEdge ? fixedRadius : undefined;
    const created = createCssSurface(scope, frame, {
        rounded, environment, nativeRoundedArt, color: style.backgroundColor !== undefined || paint?.usesBackgroundColor === true,
        image, maskImage: style.maskImage, cornerMask: style.cornerMask, fixedFillRadius, fixedBorderRadius,
        layers: style.backgroundLayers, backgroundSize: style.backgroundSize, backgroundPosition: style.backgroundPosition,
        dimensions: style.backgroundDimensions,
        liveOutline: !separateEdge && live !== undefined && style.border !== undefined && style.borderRadius !== undefined,
        borderState: !separateEdge && style.border !== undefined && paint?.usesBorderColor === true,
        fixedBorder: !separateEdge && live === undefined ? style.border : undefined,
        borderPaint: separateEdge ? undefined : style.borderPaint,
        pixelSize: !separateEdge && style.border !== undefined && nativeRoundedArt !== true ? () => physicalPixel(frame) : undefined,
    });
    if (!created.ok) return created;
    const surface = created.value;
    function refresh() {
        const current = live?.() ?? style;
        const result = surface.setBorder(separateEdge ? undefined : current.border, current.borderRadius);
        if (!result.ok) return result;
    }
    const installed = scope.watchEffect(refresh);
    if (!installed.ok) return installed;
    if (!separateEdge && style.border !== undefined && nativeRoundedArt !== true) {
        const redraw = createProtectedLayoutUpdate(refresh, { scope, label: "CSS border pixels" });
        if (!redraw.ok) return redraw;
        const refreshPixels = () => {
            const refreshed = redraw.value.request();
            if (!refreshed.ok) api.geterrorhandler()(refreshed.reason);
        };
        const watched = watchDisplayMetrics(scope, refreshPixels);
        if (!watched.ok) return watched;
        const border = surface.responsiveBorder;
        if (border !== undefined) {
            const size = hookScript(frame, "OnSizeChanged", (_, width, height) => {
                if (border.resize(width, height)) refreshPixels();
            }, scope);
            if (!size.ok) {
                border.useFallback();
                const restored = refresh();
                if (restored !== undefined) return restored;
            }
        }
    }
    return created;
}

function padding(style: NativeStyle | undefined, live?: ReadCssStyle, decorativeBorder = false): Result<Inset> {
    const read = readLayoutValue(style?.padding);
    if (!read.ok) return read;
    const [bt, br, bb, bl] = borderInsets(decorativeBorder ? undefined : (live?.() ?? style)?.border);
    const amount = read.value ?? 0;
    if (typeof amount === "number") return ok([amount + bt, amount + br, amount + bb, amount + bl]);
    const [top, right, bottom, left] = amount;
    return ok([top + bt, (right ?? top) + br, (bottom ?? top) + bb, (left ?? right ?? top) + bl]);
}

export function includeCssBorderPadding<Props extends Pick<FrameProps, "style">>(this: void, scope: RuntimeScope, props: Props,
    live?: ReadCssStyle, decorativeBorder = false): Props {
    const style = props.style;
    if (decorativeBorder || style?.border === undefined) return props;
    const adjusted = bindingComputed(scope, () => padding(style, live), "CSS border padding");
    return { ...props as OwnedRecord<Props>, style: { ...style as OwnedRecord<NativeStyle>, padding: adjusted } };
}

function insetContent(scope: RuntimeScope, frame: Frame, style: NativeStyle, live?: ReadCssStyle, decorativeBorder = false): Result<Frame> {
    const content = createFrame("Frame", undefined, frame);
    let last: Inset | undefined;
    const placed = scope.watchEffect(() => {
        const read = padding(style, live, decorativeBorder);
        if (!read.ok) return read;
        const next = read.value;
        if (last !== undefined && last.every((value, index) => value === next[index])) return;
        const [top, right, bottom, left] = next;
        if (last !== undefined) content.ClearAllPoints();
        content.SetPoint("TOPLEFT", frame, "TOPLEFT", left, -top);
        content.SetPoint("BOTTOMRIGHT", frame, "BOTTOMRIGHT", -right, bottom);
        last = next;
    });
    return placed.ok ? ok(content) : placed;
}

/** Choose native clipping and the standalone flow root for a CSS scrolling box. */
export function mountCssContent(this: void, scope: RuntimeScope, frame: Frame, style: NativeStyle,
    layout: NativeLayoutGroup | undefined, scrollHost: ScrollViewHost, live?: ReadCssStyle, decorativeBorder = false,
    stageInitial?: StageInitialLayout, layoutLabel?: string): Result<Content> {
    const overflow = style.overflow;
    const needsInset = layout === undefined && (decorativeBorder ? style.padding !== undefined : style.border !== undefined);
    const content = needsInset ? insetContent(scope, frame, style, live, decorativeBorder) : ok(frame);
    if (!content.ok) return content;
    if (overflow !== "scroll") return ok({ frame: content.value, layout });

    const scroll = mountScrollView(content.value, scope, { contentHeight: 1 }, scrollHost, true);
    if (scroll.failure !== undefined) return scroll.failure;
    scroll.frame.SetAllPoints(content.value);
    const display = style.display === "grid" ? "grid" : "flex";
    const contentStyle: NativeStyle = { ...style as OwnedRecord<NativeStyle>, display, flexDirection: style.flexDirection ?? "column" };
    // The viewport uses the declared height. The scroll child uses its content's height.
    contentStyle.width = undefined;
    contentStyle.height = undefined;
    contentStyle.minHeight = undefined;
    contentStyle.maxHeight = undefined;
    contentStyle.overflow = undefined;
    contentStyle.padding = needsInset ? undefined : style.padding;
    let contentHeight = 1;
    const resize = hookScript(scroll.content, "OnSizeChanged", (_, _width, height) => {
        const next = reveal(height);
        if (next === undefined || next === contentHeight) return;
        contentHeight = next;
        scroll.frame.SetContentHeight(Math.max(1, next));
    }, scope);
    if (!resize.ok) return resize;
    // The default viewport fills the CSS box. Read that box directly, including when the
    // native ScrollFrame has yet to resolve its anchors during staged mounting.
    // A custom host may reserve part of the CSS box for its scrollbar.
    const widthOwner = scrollHost.scrollArea === undefined ? content.value
        : (reveal(scroll.content.GetParent()) as FrameParent | undefined) ?? scroll.frame;
    const root = mountLayoutRoot(scroll.content, widthOwner, { style: contentStyle, fullWidth: true }, scope, undefined,
        stageInitial, undefined, layoutLabel === undefined ? "scroll content" : layoutLabel + " scroll content");
    if (!root.ok) return root;
    scroll.notifyVisible();
    return ok({ frame: scroll.content, layout: root.value.group });
}
