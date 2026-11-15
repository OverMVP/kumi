import type { RGB } from "../utils/colors";
import { isFiniteNumber } from "../utils/number";
import { api, reveal, type SecretValue } from "./native";

const classColors = new Map<string, Readonly<RGB>>();

function readRGB(value: unknown): Readonly<RGB> | undefined {
    const color = reveal(value);
    if (typeof color !== "object" || color === null) return undefined;

    const channels = color as { readonly r?: unknown; readonly g?: unknown; readonly b?: unknown };
    const red = reveal(channels.r);
    const green = reveal(channels.g);
    const blue = reveal(channels.b);
    if (isFiniteNumber(red) && isFiniteNumber(green) && isFiniteNumber(blue)) {
        return [red, green, blue];
    }
}

/** Returns a shared, readable RGB tuple for a WoW class file token. */
export function readClassColor(classFile: string | SecretValue<string> | undefined): Readonly<RGB> | undefined {
    const name = reveal(classFile);
    if (typeof name !== "string") return undefined;

    const cached = classColors.get(name);
    if (cached !== undefined) return cached;

    const color = readRGB(api.C_ClassColor?.GetClassColor?.(name))
        ?? readRGB(reveal(api.RAID_CLASS_COLORS)?.[name]);
    if (color !== undefined) classColors.set(name, color);
    return color;
}
