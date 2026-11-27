import { ref, type ReadonlyRef } from "../src/reactivity";
import { fail, ok, type Result } from "../src/result";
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

/** Own a native parent from the first mount and center it on display metric changes. */
export function createNativePanel(this: void, scope: RuntimeScope, events: EventApi, width: number, height: number,
    strata: FrameStrata, offsetY: number): Result<NativePanel> {
    const locked = ref(!unlockedActionSlot());
    const refreshCombat = () => { locked.value = !unlockedActionSlot(); };
    const lockedEvent = events.on(scope, "PLAYER_REGEN_DISABLED", refreshCombat);
    if (!lockedEvent.ok) return lockedEvent;
    const unlockedEvent = events.on(scope, "PLAYER_REGEN_ENABLED", refreshCombat);
    if (!unlockedEvent.ok) return unlockedEvent;

    const parent = api.UIParent as Frame;
    let host: Frame | undefined;
    let panelWidth = width;
    let anchorX: number | undefined, anchorY: number | undefined;
    let centered: boolean | undefined;
    function place(panel: Frame) {
        const pixel = physicalPixel(panel);
        const screenWidth = readFrameWidth(parent);
        const screenHeight = readFrameHeight(parent);
        const availableWidth = screenWidth === undefined || screenWidth <= 0 ? width : Math.min(width, screenWidth);
        if (panelWidth !== availableWidth) {
            panelWidth = availableWidth;
            panel.SetWidth(panelWidth);
        }
        const center = screenWidth === undefined || screenHeight === undefined;
        const x = center ? 0 : snapPixel((screenWidth - panelWidth) / 2, pixel);
        const y = center ? offsetY : snapPixel((screenHeight - height) / 2 + offsetY, pixel);
        if (center === centered && x === anchorX && y === anchorY) return;
        const point = center ? "CENTER" : "BOTTOMLEFT";
        panel.ClearAllPoints();
        panel.SetPoint(point, parent, point, x, y);
        centered = center;
        anchorX = x;
        anchorY = y;
    }
    function ensureHost(): Result<Frame> {
        if (host !== undefined) return ok(host);
        return scope.protect(() => {
            const panel = createFrame("Frame", undefined, parent);
            panel.Hide();
            panel.SetFrameStrata(strata);
            panel.SetClampedToScreen(true);
            panel.SetSize(width, height);
            panelWidth = width;
            place(panel);
            host = panel;
            return panel;
        });
    }
    function refreshPosition() {
        if (host !== undefined) place(host);
    }
    const zoom = events.on(scope, "UI_SCALE_CHANGED", refreshPosition);
    if (!zoom.ok) return zoom;
    const screen = events.on(scope, "DISPLAY_SIZE_CHANGED", refreshPosition);
    if (!screen.ok) return screen;
    const cleanup = scope.onDispose(() => { host?.Hide(); });
    if (!cleanup.ok) return cleanup;
    return ok({
        locked,
        show: () => {
            if (!scope.isActive()) return;
            const ready = ensureHost();
            if (ready.ok) ready.value.Show();
            else api.geterrorhandler()(ready.reason);
        },
        hide: () => { host?.Hide(); },
        isShown: () => host !== undefined && readFrameShown(host) === true,
        mount: (runtime, render, options) => {
            if (!scope.isActive()) return fail("Cannot mount a disposed panel");
            const ready = ensureHost();
            return ready.ok ? mountNative(ready.value, runtime, render, options) : ready;
        },
    });
}
