import type { Anchor } from "./elements";

/** Shared by the stylesheet compiler and live CSS variables. */
export function cssAnchorPoint(this: void, value: string): Anchor["point"] | undefined {
    if (value === "center") return "CENTER";
    if (value === "top-left") return "TOPLEFT";
    if (value === "top") return "TOP";
    if (value === "top-right") return "TOPRIGHT";
    if (value === "left") return "LEFT";
    if (value === "right") return "RIGHT";
    if (value === "bottom-left") return "BOTTOMLEFT";
    if (value === "bottom") return "BOTTOM";
    if (value === "bottom-right") return "BOTTOMRIGHT";
}
