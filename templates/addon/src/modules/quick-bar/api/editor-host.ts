import { ok, type Result, type Runtime, type RuntimeScope, type UIElement } from "@kumi/core";
import { ref, type ReadonlyRef } from "@kumi/state";
import { api, createFrame, mountNative, physicalPixel, readFrameHeight, readFrameShown, readFrameWidth, snapPixel,
    type EventApi, type Frame, type NativeViewOptions } from "@kumi/wow";

import { canEdit } from "./actions";

interface EditorHost {
    readonly locked: ReadonlyRef<boolean>;
    show(this: void): void;
    hide(this: void): void;
    isShown(this: void): boolean;
    mount(this: void, runtime: Runtime, render: (this: void, scope: RuntimeScope) => UIElement,
        options: NativeViewOptions): ReturnType<typeof mountNative>;
}

export function createEditorHost(scope: RuntimeScope, events: EventApi, width: number, height: number): Result<EditorHost> {
    const locked = ref(!canEdit());
    const refreshCombat = () => { locked.value = !canEdit(); };
    const lockedEvent = events.on(scope, "PLAYER_REGEN_DISABLED", refreshCombat);
    if (!lockedEvent.ok) return lockedEvent;
    const unlockedEvent = events.on(scope, "PLAYER_REGEN_ENABLED", refreshCombat);
    if (!unlockedEvent.ok) return unlockedEvent;

    const parent = api.UIParent as Frame;
    const host = createFrame("Frame", undefined, parent);
    host.SetFrameStrata("DIALOG");
    host.SetClampedToScreen(true);
    host.SetSize(width, height);
    function placeHost() {
        const pixel = physicalPixel(host);
        const screenWidth = readFrameWidth(parent);
        const screenHeight = readFrameHeight(parent);
        host.ClearAllPoints();
        if (screenWidth === undefined || screenHeight === undefined) host.SetPoint("CENTER", parent, "CENTER", 0, 70);
        else host.SetPoint("BOTTOMLEFT", parent, "BOTTOMLEFT", snapPixel((screenWidth - width) / 2, pixel),
            snapPixel((screenHeight - height) / 2 + 70, pixel));
    }
    placeHost();
    const zoom = events.on(scope, "UI_SCALE_CHANGED", placeHost);
    if (!zoom.ok) return zoom;
    const screen = events.on(scope, "DISPLAY_SIZE_CHANGED", placeHost);
    if (!screen.ok) return screen;
    host.Hide();
    return ok({
        locked,
        show: () => { host.Show(); },
        hide: () => { host.Hide(); },
        isShown: () => readFrameShown(host) === true,
        mount: (runtime, render, options) => mountNative(host, runtime, render, options),
    });
}
