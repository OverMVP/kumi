import { clamp } from "../utils/number";
import { isSecret } from "./native";

declare function tonumber(this: void, value: unknown): number | undefined;

/** Clamps a Lua numeric input, using the fallback when the input has no readable number. */
export function clampWoWNumber(value: unknown, minimum: number, maximum: number, fallback = minimum): number {
    const numeric = isSecret(value) ? undefined : tonumber(value);
    return clamp(numeric === undefined || numeric !== numeric ? fallback : numeric, minimum, maximum);
}
