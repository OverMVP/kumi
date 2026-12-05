import type { LuaMultiReturn } from "@kumi/wow-generated";
import { ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { RGB } from "../utils";
import { canAccessRegion, canWriteRegion } from "./frame-access";
import type { Frame } from "./frames";
import { isSecret, reveal } from "./native";
import { hookSecureMethod, hookScript } from "./native-hooks";
import { readNativeSkinRegion, type NativeWindowSkin } from "./native-window-skin";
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
const thumbArt = ["Track.Thumb.Begin", "Track.Thumb.Middle", "Track.Thumb.End", "Back.Texture", "Forward.Texture"] as const;
const initializedEvent = "OnInitializedFrame";

/** Visit the realized native rows without reading or changing the data provider. */
export function visitNativeScrollRows(this: void, frame: Frame, visit: (this: void, row: Frame) => Failure | void): Result<void> {
    const visited = protect(() => {
        if (!canAccessRegion(frame)) return;
        const list = frame as ScrollList;
        if (typeof reveal(list.GetView) !== "function" || typeof reveal(list.ForEachFrame) !== "function") return;
        const view = reveal(list.GetView());
        if (typeof view !== "object" || view === null) return;
        return list.ForEachFrame(raw => {
            const row = reveal(raw);
            if (!canAccessRegion(row) || reveal(row.IsShown()) !== true) return;
            return visit(row);
        });
    });
    return visited.ok ? visited.value ?? ok(undefined) : visited;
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

/** Tint the named MinimalScrollBar artwork. Keep drag geometry and native state atlases. */
export function paintNativeMinimalScrollbar(this: void, frame: Frame, skin: NativeWindowSkin, track: RGB, thumb: RGB): Result<void> {
    for (const key of trackArt) {
        const art = readNativeSkinRegion("Texture", key, frame);
        if (art === undefined) continue;
        const painted = skin.tint(art, track);
        if (!painted.ok) return painted;
    }
    for (const key of thumbArt) {
        const art = readNativeSkinRegion("Texture", key, frame);
        if (art === undefined) continue;
        const painted = skin.tint(art, thumb);
        if (!painted.ok) return painted;
    }
    return ok(undefined);
}
