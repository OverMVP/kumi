import { ref, type ReadonlyRef } from "../src/reactivity";
import { ok, type Result } from "../src/result";
import type { Runtime, RuntimeScope } from "../src/runtime";
import type { UIElement } from "../src/elements";
import type { EventApi } from "./contract";
import type { FrameStrata } from "./frame-layer";
import { readFrameHeight, readFrameShown, readFrameWidth } from "./frame-access";
import { createFrame, type Frame } from "./frames";
import { api } from "./native";
import { physicalPixel, snapPixel } from "./pixel";
import { unlockedActionSlot } from "./action-button";
import { mountNative, type NativeViewOptions } from "./view";

interface NativePanel {
    readonly locked: ReadonlyRef<boolean>;
    show(this: void): void;
    hide(this: void): void;
    isShown(this: void): boolean;
    mount(this: void, runtime: Runtime, render: (this: void, scope: RuntimeScope) => UIElement,
        options: NativeViewOptions): ReturnType<typeof mountNative>;
}

/** Own a hidden native parent for JSX pages and center it whenever display metrics change. */
export function createNativePanel(this: void, scope: RuntimeScope, events: EventApi, width: number, height: number,
    strata: FrameStrata, offsetY: number): Result<NativePanel> {
    const locked = ref(!unlockedActionSlot());
    const refreshCombat = () => { locked.value = !unlockedActionSlot(); };
    const lockedEvent = events.on(scope, "PLAYER_REGEN_DISABLED", refreshCombat);
    if (!lockedEvent.ok) return lockedEvent;
    const unlockedEvent = events.on(scope, "PLAYER_REGEN_ENABLED", refreshCombat);
    if (!unlockedEvent.ok) return unlockedEvent;

    const parent = api.UIParent as Frame;
    const host = createFrame("Frame", undefined, parent);
    host.SetFrameStrata(strata);
    host.SetClampedToScreen(true);
    let panelWidth = width;
    host.SetSize(panelWidth, height);
    function place() {
        const pixel = physicalPixel(host);
        const screenWidth = readFrameWidth(parent);
        const screenHeight = readFrameHeight(parent);
        const availableWidth = screenWidth === undefined || screenWidth <= 0 ? width : Math.min(width, screenWidth);
        if (panelWidth !== availableWidth) {
            panelWidth = availableWidth;
            host.SetWidth(panelWidth);
        }
        host.ClearAllPoints();
        if (screenWidth === undefined || screenHeight === undefined) host.SetPoint("CENTER", parent, "CENTER", 0, offsetY);
        else host.SetPoint("BOTTOMLEFT", parent, "BOTTOMLEFT", snapPixel((screenWidth - panelWidth) / 2, pixel),
            snapPixel((screenHeight - height) / 2 + offsetY, pixel));
    }
    place();
    const zoom = events.on(scope, "UI_SCALE_CHANGED", place);
    if (!zoom.ok) return zoom;
    const screen = events.on(scope, "DISPLAY_SIZE_CHANGED", place);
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
