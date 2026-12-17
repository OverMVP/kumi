import type { RuntimeScope } from "../src/runtime";
import { currentScope, watch } from "../src/reactive-scope";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { hookScript, watchFrameExtent } from "./native-hooks";
import { reveal } from "./native";
import type { Frame } from "./frames";
import { setScrollOffset, watchScrollRange, type ScrollArea as NativeScrollArea } from "./scroll-view";

/** A fixed row pool consumes whole wheel steps only while it has overflow. */
export function attachRowWheel(
    this: void,
    frame: Frame,
    scope: RuntimeScope,
    overflow: (this: void) => boolean,
    move: (this: void, steps: number) => void,
) {
    const hook = hookScript(
        frame,
        "OnMouseWheel",
        (_, raw) => {
            const delta = reveal(raw);
            if (delta !== undefined && delta !== 0) move(-delta);
        },
        scope,
    );
    scope.report(hook);
    if (!hook.ok) return;
    const enabled = scope.watchEffect(() => frame.EnableMouseWheel(overflow()));
    scope.report(enabled);
    if (!enabled.ok) {
        hook.value();
        return;
    }
    let active = true;
    const release = () => {
        if (!active) return;
        active = false;
        enabled.value();
        hook.value();
        frame.EnableMouseWheel(false);
    };
    const cleanup = scope.onDispose(release);
    if (!cleanup.ok) {
        release();
        scope.report(cleanup);
        return;
    }
    return () => {
        cleanup.value();
        release();
    };
}

/** Attach to the caller's slot, viewport and content without adding a frame. */
export function useScrollArea(resetKey?: ReadonlyRef<unknown>, owner = currentScope()) {
    if (owner === undefined) return;
    const scope = owner;
    const width = ref(1);
    const height = ref(1);
    let stopWidth: (() => void) | undefined;
    let stopContent: (() => void) | undefined;
    let stopRange: (() => void) | undefined;
    let viewport: NativeScrollArea | undefined;

    if (resetKey !== undefined)
        watch(
            () => resetKey.value,
            () => setScrollOffset(viewport, 0),
        );

    function bindWidth(this: void, frame?: Frame): void {
        stopWidth?.();
        stopWidth = undefined;
        if (frame === undefined) return;
        // The scroll child starts at 1 px. Measure the page slot so that width never depends on the child.
        const measured = watchFrameExtent(frame, scope, "width", (next) => {
            if (next >= 1) width.value = next;
        });
        if (measured.ok) stopWidth = measured.value;
        else scope.report(measured);
    }

    function bindViewport(this: void, frame?: NativeScrollArea): void {
        viewport = frame;
        stopRange?.();
        stopRange = undefined;
        if (frame === undefined) return;
        const watched = watchScrollRange(frame, scope);
        if (watched.ok) stopRange = watched.value;
        else scope.report(watched);
    }

    function bindContent(this: void, frame?: Frame): void {
        stopContent?.();
        stopContent = undefined;
        if (frame === undefined) return;
        const measured = watchFrameExtent(frame, scope, "height", (next) => {
            height.value = Math.max(1, next);
        });
        if (measured.ok) stopContent = measured.value;
        else scope.report(measured);
    }

    return {
        width,
        height,
        bindWidth,
        bindContent,
        bindViewport,
        scrollTo: (offset: number) => setScrollOffset(viewport, offset),
    };
}
