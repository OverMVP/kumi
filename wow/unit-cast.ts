import type { WoWEvent, WoWEventMap } from "./contract";
import { api, isSecret, reveal } from "./native";
import { protectNative } from "./protect";

type CastingInfo = ReturnType<typeof api.UnitCastingInfo>;
export type UnitCastDuration = NonNullable<ReturnType<typeof api.UnitCastingDuration>>;
export type UnitCastEvent = Extract<WoWEvent, `UNIT_SPELLCAST_${string}`>;
export type UnitCastInterrupter = WoWEventMap["UNIT_SPELLCAST_INTERRUPTED"][3]
    | WoWEventMap["UNIT_SPELLCAST_CHANNEL_STOP"][3]
    | WoWEventMap["UNIT_SPELLCAST_EMPOWER_STOP"][4];

export interface UnitCast {
    readonly unit: string;
    readonly channel: boolean;
    readonly duration?: UnitCastDuration;
    readonly name?: CastingInfo[0];
    readonly icon?: CastingInfo[2];
    readonly startMS?: CastingInfo[3];
    readonly endMS?: CastingInfo[4];
    readonly notInterruptible?: CastingInfo[7];
    readonly spellID?: CastingInfo[8];
    readonly castGUID?: CastingInfo[6];
    readonly castBarID?: CastingInfo[9];
    readonly empowerStages?: number;
}

function present(value: unknown): boolean {
    return isSecret(value) || value !== undefined;
}

function readDuration(unit: string, channel: boolean, empowered: boolean) {
    if (empowered) return api.UnitEmpoweredChannelDuration?.(unit, true);
    return channel ? api.UnitChannelDuration?.(unit) : api.UnitCastingDuration?.(unit);
}

export function getUnitCastDuration(this: void, unit: string, channel: boolean, empowered = false): UnitCastDuration | undefined {
    const [success, value] = protectNative(readDuration, unit, channel, empowered);
    if (success) return value;
}

function readCast(unit: string): UnitCast | undefined {
    let duration = getUnitCastDuration(unit, false);
    let channel = false;
    if (!present(duration)) {
        duration = getUnitCastDuration(unit, true);
        channel = present(duration);
    }

    if (!channel) {
        const [name, , icon, startMS, endMS, , castGUID, notInterruptible, spellID, castBarID] = api.UnitCastingInfo(unit);
        if (present(name)) return { unit, channel: false, duration, name, icon, startMS, endMS, notInterruptible, spellID, castGUID, castBarID };
    }

    const [name, , icon, startMS, rawEndMS, , notInterruptible, spellID, , rawStages, castBarID] = api.UnitChannelInfo(unit);
    const stages = reveal(rawStages);
    const empowerStages = stages !== undefined && stages > 0 ? stages : undefined;
    let endMS = rawEndMS;
    if (empowerStages !== undefined) {
        duration = getUnitCastDuration(unit, true, true);
        // Channel info ends at the last charge. Empowered duration and fallback timing include the hold.
        const [success, value] = protectNative(api.GetUnitEmpowerHoldAtMaxTime, unit);
        const hold = success ? reveal(value) : undefined;
        const readableEnd = reveal(rawEndMS);
        if (hold !== undefined && hold > 0 && readableEnd !== undefined) endMS = readableEnd + hold;
    }

    if (present(name) || present(duration)) {
        return { unit, channel: true, duration, name, icon, startMS, endMS, notInterruptible, spellID, castBarID, empowerStages };
    }
}

/** Read the active cast or channel while preserving values that the client marks secret. */
export function readUnitCast(this: void, unit: string): UnitCast | undefined {
    const [success, value] = protectNative(readCast, unit);
    if (success) return value;
}

const interrupterPosition: Partial<Record<UnitCastEvent, number>> = {
    UNIT_SPELLCAST_INTERRUPTED: 2,
    UNIT_SPELLCAST_CHANNEL_STOP: 2,
    UNIT_SPELLCAST_EMPOWER_STOP: 3,
};

/** The payload starts after the unit token. */
export function castInterrupter(this: void, event: UnitCastEvent | undefined, ...payload: unknown[]): UnitCastInterrupter | undefined {
    if (event === undefined) return;
    const position = interrupterPosition[event];
    if (position === undefined) return;
    const value = payload[position];
    if (isSecret(value) || typeof value === "string") return value as UnitCastInterrupter;
}

export function castNotInterruptible(this: void, info: Pick<UnitCast, "notInterruptible">,
    event?: UnitCastEvent): UnitCast["notInterruptible"] {
    if (event === "UNIT_SPELLCAST_NOT_INTERRUPTIBLE") return true;
    if (event === "UNIT_SPELLCAST_INTERRUPTIBLE") return false;
    return info.notInterruptible;
}
