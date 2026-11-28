import type { MouseButton } from "../src/elements";
import { api, reveal } from "./native";

const releaseGrace = 0.05;

/** A button's native OnClick can follow OnMouseUp or a drag-stop callback. */
export function createPointerClickGate(maxDuration: number) {
    let button: MouseButton | undefined;
    let started: number | undefined;
    let released: number | undefined;
    let dragged = false;

    return {
        press: (next: MouseButton) => {
            button = next;
            started = reveal(api.GetTime());
            released = undefined;
            dragged = false;
        },
        drag: () => { dragged = true; },
        release: (next: MouseButton) => {
            if (next === button) released = reveal(api.GetTime());
        },
        clear: () => { button = undefined; },
        accept: (next: MouseButton) => {
            if (button !== next) return true;
            button = undefined;
            const now = reveal(api.GetTime());
            // A later activation without a fresh pointer press is not part of this gesture.
            if (now !== undefined && released !== undefined && now - released > releaseGrace) return true;
            const end = released ?? now;
            return !dragged && (started === undefined || end === undefined || end - started <= maxDuration);
        },
    };
}
