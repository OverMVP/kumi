import { hexToRGB, type RGBA } from "../utils/colors";
import { isSecret } from "./native";

/** CSS colors can carry a separate alpha in the last byte. */
export function readCssColor(this: void, value: string): RGBA | undefined {
    if (isSecret(value)) return;
    const hasAlpha = value.length === 9 && value.startsWith("#");
    const rgb = hexToRGB(hasAlpha ? value.slice(0, 7) : value);
    if (rgb === undefined) return;
    const alpha = hasAlpha ? hexToRGB(value.slice(7) + "0000")?.[0] : 1;
    if (alpha !== undefined) return [rgb[0], rgb[1], rgb[2], alpha];
}
