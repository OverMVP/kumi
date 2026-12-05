import type { Anchor, NodeRect } from "../src";
import type { Frame, FrameMap } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { protect } from "./protect";

function nearestScrollViewport(control: Frame) {
    let content = control;
    let parent = reveal(content.GetParent()) as Frame | undefined;
    while (parent !== undefined) {
        if (parent.GetObjectType() === "ScrollFrame") return { viewport: parent as FrameMap["ScrollFrame"], content };
        content = parent;
        parent = reveal(content.GetParent()) as Frame | undefined;
    }
}

/** Space around a control inside its nearest native scroll viewport, in the control's local units. */
export function readScrollViewportSpace(this: void, control: Frame) {
    const measured = protect(() => {
        const region = nearestScrollViewport(control);
        if (region === undefined) return;
        const { viewport, content } = region;
        const controlScale = reveal(control.GetEffectiveScale());
        const contentScale = reveal(content.GetEffectiveScale());
        const viewportScale = reveal(viewport.GetEffectiveScale());
        const controlTop = reveal(control.GetTop());
        const controlBottom = reveal(control.GetBottom());
        const contentTop = reveal(content.GetTop());
        const viewportHeight = reveal(viewport.GetHeight());
        const offset = reveal(viewport.GetVerticalScroll());
        if (controlScale === undefined || controlScale <= 0 || contentScale === undefined || viewportScale === undefined
            || controlTop === undefined || controlBottom === undefined || contentTop === undefined
            || viewportHeight === undefined || offset === undefined) return;
        // Measure within the scroll child, then apply the native offset exactly once.
        const visibleTop = (contentTop * contentScale - offset * viewportScale) / controlScale;
        const visibleHeight = viewportHeight * viewportScale / controlScale;
        return { above: visibleTop - controlTop, below: controlBottom - visibleTop + visibleHeight };
    });
    return measured.ok ? measured.value : undefined;
}

function readScreenSpace(control: Frame, rect: NodeRect, margin: number) {
    const measured = protect(() => {
        const screen = rawField<Frame>(api, "UIParent");
        if (screen === undefined) return;
        const scale = reveal(control.GetEffectiveScale());
        const screenScale = reveal(screen.GetEffectiveScale());
        const width = reveal(screen.GetWidth());
        const height = reveal(screen.GetHeight());
        if (scale === undefined || scale <= 0 || screenScale === undefined || screenScale <= 0
            || width === undefined || height === undefined || width <= 0 || height <= 0) return;
        const ratio = screenScale / scale;
        return {
            above: height * ratio - rect.bottom - rect.height - margin,
            below: rect.bottom - margin,
            left: margin,
            right: width * ratio - margin,
        };
    });
    return measured.ok ? measured.value : undefined;
}

export interface PopoverTrigger {
    readonly native?: Frame;
    rect(this: object): NodeRect | undefined;
}

export interface PopoverPlacementOptions {
    readonly contentHeight: number;
    readonly contentWidth?: number;
    readonly borderHeight?: number;
    readonly gap?: number;
    readonly screenMargin?: number;
}

/** Fit a popup to its trigger, flipping it when the screen or nearest scroll viewport has more room above. */
export function readPopoverPlacement(this: void, control: PopoverTrigger, options: PopoverPlacementOptions) {
    const { contentHeight: desired, borderHeight = 0, gap = 4, screenMargin = 4 } = options;
    if (!Number.isFinite(desired) || desired <= 0 || !Number.isFinite(borderHeight) || borderHeight < 0
        || !Number.isFinite(gap) || gap < 0 || !Number.isFinite(screenMargin) || screenMargin < 0) return;
    const rect = control.rect();
    const frame = control.native;
    if (rect === undefined || frame === undefined) return;
    const scroll = readScrollViewportSpace(frame);
    const screen = readScreenSpace(frame, rect, screenMargin);
    const space = scroll !== undefined && screen !== undefined
        ? { above: Math.min(scroll.above, screen.above), below: Math.min(scroll.below, screen.below) }
        : scroll ?? screen;
    const reserved = gap + borderHeight;
    const above = space !== undefined && space.below < desired + reserved && space.above > space.below;
    const limit = space === undefined ? undefined : (above ? space.above : space.below) - reserved;
    const contentHeight = Math.min(desired, limit ?? desired);
    if (contentHeight <= 0) return;
    const offset = rect.height + gap;
    const desiredWidth = options.contentWidth ?? rect.width;
    const width = screen === undefined ? desiredWidth : Math.min(desiredWidth, screen.right - screen.left);
    if (!Number.isFinite(width) || width <= 0) return;
    const left = screen === undefined ? rect.left : Math.max(screen.left, Math.min(rect.left, screen.right - width));
    const x = left - rect.left;
    const anchor: Anchor = above ? { point: "BOTTOMLEFT", x, y: offset } : { point: "TOPLEFT", x, y: -offset };
    return { anchor, width, contentHeight, limit };
}
