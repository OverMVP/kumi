import { bindValue, ok, type Element, type Lifetime } from "../src";
import type { OwnedRecord } from "../src/owned-collections";
import { createFrame, type Frame, type FrameMap } from "./frames";
import { reveal } from "./native";
import { hookScrollRange } from "./native-hooks";
import { createScrollMotion } from "../animation/scroll-motion";

export type ScrollArea = FrameMap["ScrollFrame"] & {
    content: Frame;
    SetContentHeight(this: object, height: number): void;
    /** Move immediately and cancel any wheel motion. */
    SetScrollOffset?(this: object, offset: number): void;
};

export type CreateScrollArea = (this: void, parent: Frame) => ScrollArea;

export interface ScrollViewHost {
    scrollArea?: CreateScrollArea;
    /** Default wheel motion for native scrollviews and CSS overflow. */
    readonly smoothScroll?: boolean;
    reduceMotion?(this: void): boolean;
}

// Some hosts report the extent after applying the frame scale, while
// SetVerticalScroll and OnVerticalScroll use the scroll child's local units.
// Only undo that conversion when both the measured height and the scale agree.
function readRange(viewport: FrameMap["ScrollFrame"], content?: Frame) {
    const range = reveal(viewport.GetVerticalScrollRange());
    if (content === undefined || range === undefined || range <= 0) return range;
    const scale = reveal(viewport.GetEffectiveScale());
    if (scale === undefined || scale === 1 || scale <= 0) return range;
    const total = reveal(content.GetHeight());
    const height = reveal(viewport.GetHeight());
    if (total === undefined || height === undefined || total <= height || height <= 0) return range;
    const logical = total - height;
    return Math.abs(range - logical) > 1 && Math.abs(range - logical * scale) < 1 ? logical : range;
}

function createDefaultArea(parent: Frame, scope: Lifetime, layoutOwnsWidth: boolean, smooth: boolean | undefined,
    reduceMotion: ScrollViewHost["reduceMotion"]) {
    const viewport = createFrame("ScrollFrame", undefined, parent);
    const content = createFrame("Frame", undefined, viewport);
    content.SetSize(1, 1);
    viewport.SetScrollChild(content);
    if (!layoutOwnsWidth) viewport.SetScript("OnSizeChanged", (_, width) => {
        const available = reveal(width);
        if (available !== undefined) content.SetWidth(Math.max(1, available));
    });
    const motion = createScrollMotion(scope, { smooth, reduceMotion,
        readOffset: () => reveal(viewport.GetVerticalScroll()), readRange: () => readRange(viewport, content),
        applyOffset: offset => { viewport.SetVerticalScroll(offset); },
    });
    viewport.EnableMouseWheel(true);
    viewport.SetScript("OnMouseWheel", (_, raw) => {
        const delta = reveal(raw);
        if (delta !== undefined) motion.wheel(delta);
    });
    viewport.HookScript("OnHide", motion.cancel);
    return Object.assign(viewport as OwnedRecord<typeof viewport>, {
        content,
        SetContentHeight(this: object, height: number) { content.SetHeight(height); },
        SetScrollOffset(this: object, offset: number) { motion.setOffset(offset); },
    });
}

/** Immediately scroll to a position, including when a wheel animation is running. */
export function setScrollOffset(this: void, frame: ScrollArea | undefined, offset: number): void {
    if (frame === undefined || !Number.isFinite(offset)) return;
    if (frame.SetScrollOffset !== undefined) { frame.SetScrollOffset(offset); return; }
    const range = reveal(frame.GetVerticalScrollRange());
    if (range !== undefined) frame.SetVerticalScroll(Math.max(0, Math.min(range, offset)));
}

/** Release the wheel when content fits and cancel stale scroll offsets after a shrink. */
export function watchScrollRange(this: void, frame: ScrollArea, scope: Lifetime, wheelEnabled?: (this: void) => boolean) {
    function sync(this: void) {
        const wheelAllowed = wheelEnabled?.() !== false;
        const updated = scope.protect(() => {
            const limit = readRange(frame, frame.content);
            if (limit === undefined || !Number.isFinite(limit)) return;
            const offset = reveal(frame.GetVerticalScroll());
            if (offset !== undefined && offset > limit) setScrollOffset(frame, limit);
            frame.EnableMouseWheel(limit > 0 && wheelAllowed);
        });
        if (!updated.ok) scope.nextTick(() => updated);
    }
    const installed = hookScrollRange(frame, sync, scope);
    if (!installed.ok) return installed;
    if (wheelEnabled === undefined) {
        sync();
        return installed;
    }
    const watched = scope.watchEffect(sync);
    if (!watched.ok) {
        installed.value();
        return watched;
    }
    return ok(() => {
        watched.value();
        installed.value();
    });
}

export function mountScrollView(parent: Frame, scope: Lifetime, props: Element<"scrollview">["props"], host: ScrollViewHost,
    layoutOwnsWidth = false) {
    const frame = host.scrollArea?.(parent) ?? createDefaultArea(parent, scope, layoutOwnsWidth, props.smooth ?? host.smoothScroll, host.reduceMotion);
    const failure = bindValue(scope, props.contentHeight, height => {
        const visible = reveal(height);
        if (visible !== undefined && Number.isFinite(visible)) frame.SetContentHeight(Math.max(1, visible));
    });
    if (props.onScroll) frame.HookScript("OnVerticalScroll", (_, raw) => {
        const offset = reveal(raw);
        if (offset !== undefined && scope.isActive()) props.onScroll?.(offset);
    });
    let visible = false;
    const notifyHidden = () => {
        if (!visible) return;
        visible = false;
        props.onHide?.();
    };
    const notifyVisible = () => {
        if (visible || !scope.isActive() || reveal(frame.IsVisible()) !== true) return;
        visible = true;
        props.onShow?.();
    };
    if (props.onShow || props.onHide) {
        frame.HookScript("OnShow", notifyVisible);
        frame.HookScript("OnHide", notifyHidden);
        scope.onDispose(notifyHidden);
    }

    return { frame, content: frame.content, failure, notifyVisible };
}
