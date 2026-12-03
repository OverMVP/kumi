import type { CooldownValue, NativeCooldown } from "../src";
import type { FrameMap } from "./frames";

type NativeDuration = Parameters<FrameMap["Cooldown"]["SetCooldownFromDurationObject"]>[0];

/**
 * Box a client duration object, such as `C_ActionBar.GetActionCooldownDuration`, for a JSX `cooldown`. The cooldown
 * passes it to the client without reading its times, so secret cooldowns keep their swipe. Publish a new box when
 * the client reports a change; the element compares boxes by identity.
 */
export function cooldownDuration(this: void, duration: NativeDuration | undefined): NativeCooldown | undefined {
    return duration === undefined || duration === null ? undefined : { nativeDuration: duration } as NativeCooldown;
}

export function readNativeCooldown(this: void, value: CooldownValue | NativeCooldown | undefined): NativeDuration | undefined {
    if (typeof value !== "object" || value === null || !("nativeDuration" in value)) return undefined;
    return value.nativeDuration as NativeDuration;
}
