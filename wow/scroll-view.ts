import { bindValue, type Element, type RuntimeScope } from "../src";
import type { OwnedRecord } from "../src/owned-collections";
import { createFrame, type Frame, type FrameMap } from "./frames";
import { reveal } from "./native";

export type ScrollArea = FrameMap["ScrollFrame"] & {
    content: Frame;
    SetContentHeight(this: object, height: number): void;
};

export type CreateScrollArea = (this: void, parent: Frame) => ScrollArea;

function createDefaultArea(parent: Frame, layoutOwnsWidth: boolean) {
    const viewport = createFrame("ScrollFrame", undefined, parent);
    const content = createFrame("Frame", undefined, viewport);
    content.SetSize(1, 1);
    viewport.SetScrollChild(content);
    if (!layoutOwnsWidth) viewport.SetScript("OnSizeChanged", (_, width) => {
        const available = reveal(width);
        if (available !== undefined) content.SetWidth(Math.max(1, available));
    });
    viewport.EnableMouseWheel(true);
    viewport.SetScript("OnMouseWheel", (_, raw) => {
        const delta = reveal(raw);
        const current = reveal(viewport.GetVerticalScroll());
        const maximum = reveal(viewport.GetVerticalScrollRange());
        if (delta === undefined || current === undefined || maximum === undefined) return;
        viewport.SetVerticalScroll(Math.max(0, Math.min(maximum, current - delta * 30)));
    });
    return Object.assign(viewport as OwnedRecord<typeof viewport>, {
        content,
        SetContentHeight(this: object, height: number) { content.SetHeight(height); },
    });
}

export function mountScrollView(parent: Frame, scope: RuntimeScope, props: Element<"scrollview">["props"], create?: CreateScrollArea,
    layoutOwnsWidth = false) {
    const frame = create?.(parent) ?? createDefaultArea(parent, layoutOwnsWidth);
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
