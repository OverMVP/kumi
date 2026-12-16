import { ref } from "../src/reactivity";
import { defineStore } from "../state/setup-store";
import type { HostedButton } from "./button-root";
import { bindMinimapButton, readMinimap, type MinimapDirection } from "./minimap";
import { reveal } from "./native";
import { createNativeTooltipPort } from "./native-tooltip";

export interface MinimapLauncherOptions {
    /** Save the direction under minimap-<key> in the addon's account storage. */
    readonly persistKey?: string;
    readonly direction?: MinimapDirection;
    readonly square?: boolean;
    readonly inset?: number;
    readonly draggable?: boolean;
}

const defaultDirection = { x: -1, y: -1 };

function valid(direction: MinimapDirection) {
    return Number.isFinite(direction.x) && Number.isFinite(direction.y) && (direction.x !== 0 || direction.y !== 0);
}

/** @internal Resolve the map when mounting this view, including after a combat deferral. */
export function minimapButtonRoot(this: void, { persistKey, direction, square, inset, draggable }: MinimapLauncherOptions,
    rightClick: boolean): NonNullable<HostedButton["buttonRoot"]> {
    return {
        tooltip: createNativeTooltipPort,
        parent: readMinimap,
        attach(scope, button) {
            const initial = direction !== undefined && valid(direction) ? direction : defaultDirection;
            const saved = persistKey === undefined ? undefined : defineStore("minimap-" + persistKey,
                () => ({ direction: ref<MinimapDirection>(initial) }), { persist: { pick: ["direction"] } })(scope);
            const map = readMinimap();
            if (rightClick) button.RegisterForClicks("LeftButtonUp", "RightButtonUp");
            const binding = bindMinimapButton(scope, button, {
                direction: saved !== undefined && valid(saved.direction) ? saved.direction : initial,
                inset, square, draggable: draggable === true,
                // A dock can temporarily take over an addon button. Do not write through its anchors.
                enabled: () => reveal(button.GetParent()) === map,
                place: point => {
                    if (map === undefined || reveal(button.GetParent()) !== map) return;
                    button.ClearAllPoints();
                    button.SetPoint("CENTER", map, "CENTER", point.x, point.y);
                },
                save: next => {
                    if (saved !== undefined) saved.direction = next;
                },
            });
            return binding.ok ? undefined : binding;
        },
    };
}
