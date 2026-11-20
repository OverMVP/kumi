import type { ClickEvent, MouseButton } from "../src/elements";
import { api, reveal } from "./native";

export function readMouseButton(this: void, raw: unknown): MouseButton | undefined {
    const button = reveal(raw);
    if (button !== "LeftButton" && button !== "RightButton" && button !== "MiddleButton"
        && button !== "Button4" && button !== "Button5") return;
    return button;
}

export function readClickEvent(this: void, raw: unknown): ClickEvent | undefined {
    const button = readMouseButton(raw);
    if (button === undefined) return;
    return {
        button,
        shift: reveal(api.IsShiftKeyDown?.()) === true,
        ctrl: reveal(api.IsControlKeyDown?.()) === true,
        alt: reveal(api.IsAltKeyDown?.()) === true,
    };
}
