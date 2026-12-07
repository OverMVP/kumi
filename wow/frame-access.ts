import { fail, ok, type Result } from "../src/result";
import type { FontString, Frame, FrameEventRegistration, FrameMap, Region, Texture } from "./frames";
import { api, reveal, type SecretValue } from "./native";
import { protect } from "./protect";

type NativeRegion = Pick<Frame, "IsForbidden">;
type ProtectionRegion = Pick<Frame, "IsForbidden" | "IsProtected">;

export function canAccessRegion<T extends NativeRegion>(region: T | SecretValue<T> | undefined): region is T {
    const readable = reveal(region);
    return readable !== undefined && reveal(readable.IsForbidden()) === false;
}

/** Whether combat lockdown is on. An unreadable state counts as locked, so code that must wait for combat to end waits. */
export function isCombatLocked(this: void): boolean {
    return reveal(api.InCombatLockdown()) !== false;
}

/** Whether the region is accessible and the client reports it unprotected, so addon code may change it during combat. */
export function isUnprotectedRegion(this: void, region: ProtectionRegion | undefined): boolean {
    if (!canAccessRegion(region)) return false;
    const [state] = region.IsProtected();
    return reveal(state) === false;
}

/** Whether the region is accessible and the client confirms it protected. Unreadable protection is neither confirmed state. */
export function isProtectedRegion(this: void, region: ProtectionRegion | undefined): boolean {
    if (!canAccessRegion(region)) return false;
    const [state] = region.IsProtected();
    return reveal(state) === true;
}

/** Whether addon code may move, resize, show or hide the region now: outside combat lockdown, or an unprotected region. */
export function canWriteRegion(this: void, region: ProtectionRegion | undefined): boolean {
    if (!canAccessRegion(region)) return false;
    return !isCombatLocked() || isUnprotectedRegion(region);
}

export function readFrameWidth(this: void, region: Pick<Frame, "GetWidth">): number | undefined {
    return reveal(region.GetWidth());
}

export function readFrameHeight(this: void, region: Pick<Frame, "GetHeight">): number | undefined {
    return reveal(region.GetHeight());
}

export function readFrameScale(this: void, region: Pick<Frame, "GetEffectiveScale">): number | undefined {
    return reveal(region.GetEffectiveScale());
}

export function readFrameLocalScale(this: void, region: Pick<Frame, "GetScale">): number | undefined {
    return reveal(region.GetScale());
}

export function readFrameVisible(this: void, region: Pick<Frame, "IsVisible">): boolean | undefined {
    return reveal(region.IsVisible());
}

export function readFrameShown(this: void, region: Pick<Frame, "IsShown">): boolean | undefined {
    return reveal(region.IsShown());
}

export function readFontPath(this: void, region: FontString | FrameMap["EditBox"]): string | undefined {
    const [raw] = region.GetFont();
    const path = reveal(raw);
    return typeof path === "string" ? path : undefined;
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
