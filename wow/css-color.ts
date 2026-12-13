import { hexToRGBA, type RGBA } from "../utils/colors";
import { isSecret } from "./native";

/** CSS colors can carry a separate alpha in the last byte. */
export function readCssColor(this: void, value: string): RGBA | undefined {
    if (isSecret(value) || value.length === 8) return;
    return hexToRGBA(value);
}
