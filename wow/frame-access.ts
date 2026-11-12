import { fail, ok, type Result } from "../src/result";
import type { Frame, FrameEventRegistration, Region, Texture } from "./frames";
import { reveal, type SecretValue } from "./native";
import { protect } from "./protect";

type NativeRegion = Pick<Frame, "IsForbidden">;

export function canAccessRegion<T extends NativeRegion>(region: T | SecretValue<T> | undefined): region is T {
    const readable = reveal(region);
    return readable !== undefined && reveal(readable.IsForbidden()) === false;
}

/** Read a texture from a heterogeneous native region list. */
export function asTexture(region: Region | SecretValue<Region> | undefined): Texture | undefined {
    if (canAccessRegion(region) && reveal(region.IsObjectType("Texture")) === true) {
        return region as Texture;
    }
}

/** Change one native subscription only when its current state is readable and differs. */
export function setFrameEventListening(frame: NativeRegion & FrameEventRegistration, event: string, enabled: boolean): Result<void> {
    if (!canAccessRegion(frame)) return fail("Frame is inaccessible");
    const [registered] = frame.IsEventRegistered(event);
    const listening = reveal(registered);
    if (listening === undefined) return fail("Event registration is unreadable");
    if (listening === enabled) return ok(undefined);
    return protect(() => {
        if (enabled) frame.RegisterEvent(event);
        else frame.UnregisterEvent(event);
    });
}
