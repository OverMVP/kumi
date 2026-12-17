import { type RGBA } from "../utils";
import { canAccessRegion, canWriteRegion } from "./frame-access";
import type { Frame, Region } from "./frames";
import { rawField, setRawField } from "./lua-table";
import { reveal } from "./native";

export function available(registry: object, target: Region, owner: object) {
    const current = rawField(registry, target);
    return current === undefined || current === owner;
}

export function release(registry: object, target: Region, owner: object) {
    if (rawField(registry, target) === owner) setRawField(registry, target, undefined);
}

export function canChange(region: Region) {
    if (!canAccessRegion(region)) return false;
    const frame = reveal(region.IsObjectType("Frame")) === true ? region as Frame : reveal(region.GetParent()) as Frame | undefined;
    return canWriteRegion(frame);
}

export function readColor(r: unknown, g: unknown, b: unknown, a: unknown): RGBA | undefined {
    const red = reveal(r);
    const green = reveal(g);
    const blue = reveal(b);
    const alpha = reveal(a);
    if (typeof red === "number" && typeof green === "number" && typeof blue === "number" && typeof alpha === "number") {
        return [red, green, blue, alpha];
    }
}

export function sameInk(current: Readonly<RGBA> | undefined, previous: Readonly<RGBA>): boolean {
    return current !== undefined && current[0] === previous[0] && current[1] === previous[1] && current[2] === previous[2] && current[3] === previous[3];
}
