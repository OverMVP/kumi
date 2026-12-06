import type { LuaMultiReturn } from "@kumi/wow-generated";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { RGB } from "../utils";
import { canAccessRegion, canWriteRegion } from "./frame-access";
import type { Frame } from "./frames";
import { isSecret, reveal } from "./native";
import { hookSecureMethod, hookScript } from "./native-hooks";
import type { NativeButtonChromeStyle } from "./native-button-chrome";
import { readNativeSkinRegion, type NativeSkinSurface, type NativeWindowSkin } from "./native-window-skin";
import { protect } from "./protect";

interface ScrollList extends Frame {
    GetView(this: ScrollList): unknown;
    ForEachFrame(this: ScrollList, visit: (this: void, frame: Frame) => Failure | void): Failure | undefined;
    RegisterCallback(this: ScrollList, event: string, callback: (this: void) => void, owner: object): void;
    UnregisterCallback(this: ScrollList, event: string, owner: object): void;
}

type PageIterator = (this: void, state: unknown, previous: number) => LuaMultiReturn<[index?: number, frame?: Frame]>;

interface PagedList extends Frame {
    EnumerateFrames(this: PagedList): LuaMultiReturn<[iterator: PageIterator, state: unknown, previous: number]>;
    DisplayViewsForCurrentPage(this: PagedList): void;
}

const trackArt = ["Track.Begin", "Track.Middle", "Track.End"] as const;
const thumbArt = ["Track.Thumb.Begin", "Track.Thumb.Middle", "Track.Thumb.End"] as const;
const stepperArt = ["Back.Texture", "Forward.Texture"] as const;
const initializedEvent = "OnInitializedFrame";

type VisitScrollRow = (this: void, row: Frame) => Failure | void;

/** Visit the realized native rows without reading or changing the data provider. */
export function visitNativeScrollRows(this: void, frame: Frame, visit: VisitScrollRow): Result<void>;
/** Report false when the view, a row or its visibility is unreadable. */
export function visitNativeScrollRows(this: void, frame: Frame, visit: VisitScrollRow, requireComplete: true): Result<boolean>;
export function visitNativeScrollRows(this: void, frame: Frame, visit: VisitScrollRow, requireComplete = false): Result<boolean | void> {
    const visited = protect(() => {
        if (!canAccessRegion(frame)) return;
        const list = frame as ScrollList;
        if (typeof reveal(list.GetView) !== "function" || typeof reveal(list.ForEachFrame) !== "function") return;
        const view = reveal(list.GetView());
        if (typeof view !== "object" || view === null) return;
        let complete = true;
        const failure = list.ForEachFrame(raw => {
            const row = reveal(raw);
            if (!canAccessRegion(row)) {
                complete = false;
                return;
            }
            const shown = reveal(row.IsShown());
            if (shown === true) return visit(row);
            if (shown === undefined) complete = false;
        });
        return failure ?? (requireComplete ? ok(complete) : undefined);
    });
    return visited.ok ? visited.value ?? ok(requireComplete ? false : undefined) : visited;
}

/** Invalidate decoration after native initialization and on showing the list again. */
export function observeNativeScrollRows(this: void, frame: Frame, scope: RuntimeScope,
    refresh: (this: void) => void): Result<boolean> {
    if (!canWriteRegion(frame)) return ok(false);
    const list = frame as ScrollList;
    if (typeof reveal(list.RegisterCallback) !== "function" || typeof reveal(list.UnregisterCallback) !== "function"
        || typeof reveal(list.ForEachFrame) !== "function") return ok(false);
    const shown = hookScript(frame, "OnShow", refresh, scope);
    if (!shown.ok) return shown;
    const callbackOwner = {};
    let onRefresh: ((this: void) => void) | undefined = refresh;
    const cleanup = scope.onDispose(() => {
        onRefresh = undefined;
        if (canAccessRegion(frame)) protect(() => list.UnregisterCallback(initializedEvent, callbackOwner));
    });
    if (!cleanup.ok) {
        shown.value();
        return cleanup;
    }

    // The view captures the native handler during SetView. Subscribe to the event the handler emits.
    const registered = protect(() => list.RegisterCallback(initializedEvent, () => {
        const callback = onRefresh;
        if (callback !== undefined) protect(callback);
    }, callbackOwner));
    if (!registered.ok) {
        onRefresh = undefined;
        cleanup.value();
        protect(() => list.UnregisterCallback(initializedEvent, callbackOwner));
        shown.value();
        return registered;
    }
    return ok(true);
}

/** Visit the realized page, including header frames without element data. */
export function visitNativePageRows(this: void, frame: Frame, visit: (this: void, row: Frame) => Failure | void): Result<void> {
    const visited = protect(() => {
        if (!canAccessRegion(frame)) return;
        const list = frame as PagedList;
        if (typeof reveal(list.EnumerateFrames) !== "function") return;
        const [rawIterator, state, first] = list.EnumerateFrames();
        const next = reveal(rawIterator);
        const start = reveal(first);
        if (typeof next !== "function" || isSecret(state) || typeof start !== "number") return;
        let previous = start;
        while (true) {
            const [rawIndex, raw] = next(state, previous);
            const index = reveal(rawIndex);
            if (typeof index !== "number") return;
            previous = index;
            const row = reveal(raw);
            if (!canAccessRegion(row) || reveal(row.IsShown()) !== true) continue;
            const failure = visit(row);
            if (failure !== undefined) return failure;
        }
    });
    return visited.ok ? visited.value ?? ok(undefined) : visited;
}

/** Invalidate a page after data replacement, page navigation or native layout. */
export function observeNativePageRows(this: void, frame: Frame, scope: RuntimeScope,
    refresh: (this: void) => void): Result<boolean> {
    if (!canWriteRegion(frame)) return ok(false);
    const list = frame as PagedList;
    if (typeof reveal(list.DisplayViewsForCurrentPage) !== "function") return ok(false);
    const displayed = hookSecureMethod(list, "DisplayViewsForCurrentPage", refresh, scope);
    if (!displayed.ok) return displayed;
    const shown = hookScript(frame, "OnShow", refresh, scope);
    if (!shown.ok) {
        displayed.value();
        return shown;
    }
    return ok(true);
}

function paintScrollArt(frame: Frame, paths: readonly string[], skin: NativeWindowSkin, color: RGB, replaced = false): Result<void> {
    for (const key of paths as OwnedReadonlyArray<string>) {
        const art = readNativeSkinRegion("Texture", key, frame);
        if (art === undefined) continue;
        const painted = replaced ? skin.fade(art) : skin.tint(art, color);
        if (!painted.ok) return painted;
    }
    return ok(undefined);
}

interface FlatScrollbarStyle {
    readonly track: NativeSkinSurface;
    readonly thumb: NativeButtonChromeStyle;
}

export function observeNativeMinimalScrollbar(this: void, frame: Frame, scope: RuntimeScope,
    refresh: (this: void) => void): Result<boolean> {
    const track = readNativeSkinRegion("Frame", "Track", frame);
    if (track === undefined || !canWriteRegion(track)) return ok(false);
    const resized = hookScript(track, "OnSizeChanged", refresh, scope);
    if (!resized.ok) return resized;
    const thumb = readNativeSkinRegion("Button", "Track.Thumb", frame);
    if (thumb !== undefined) {
        const shown = hookScript(thumb, "OnShow", refresh, scope);
        if (!shown.ok) {
            resized.value();
            return shown;
        }
    }
    return ok(true);
}

/** Replace the artwork while keeping the same track, thumb, stepper and drag behavior. */
export function paintNativeMinimalScrollbar(this: void, frame: Frame, skin: NativeWindowSkin, track: RGB, thumb: RGB,
    flat?: FlatScrollbarStyle): Result<void> {
    let trackReplaced = false;
    let thumbReplaced = false;
    if (flat !== undefined) {
        const trackFrame = readNativeSkinRegion("Frame", "Track", frame);
        if (trackFrame !== undefined) {
            const surface = skin.panel(trackFrame, flat.track);
            if (!surface.ok) return surface;
            trackReplaced = surface.value;
        }
        const thumbFrame = readNativeSkinRegion("Button", "Track.Thumb", frame);
        if (thumbFrame !== undefined) {
            const surface = skin.control(thumbFrame, flat.thumb, {});
            if (!surface.ok) return surface;
            thumbReplaced = surface.value;
        }
    }
    const trough = paintScrollArt(frame, trackArt, skin, track, trackReplaced);
    if (!trough.ok) return trough;
    if (!thumbReplaced) {
        const handle = paintScrollArt(frame, thumbArt, skin, thumb);
        if (!handle.ok) return handle;
    }
    return paintScrollArt(frame, stepperArt, skin, thumb);
}
