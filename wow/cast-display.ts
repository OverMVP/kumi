import type { WoWEventMap } from "./contract";
import { api, isSecret, reveal } from "./native";
import { protectNative } from "./protect";
import { readUnitCast, type UnitCast, type UnitCastInterrupter } from "./unit-cast";
import { clamp } from "../utils/number";

export interface CastLatency {
    readonly milliseconds: number;
    readonly fraction?: number;
    readonly fromRight: boolean;
}

export type CastDisplay =
    | {
          readonly kind: "timed";
          readonly cast: UnitCast;
          readonly tone: "cast" | "channel" | "locked";
          readonly latency?: CastLatency;
          readonly nativeLock?: { readonly value: UnitCast["notInterruptible"] };
      }
    | {
          readonly kind: "result";
          readonly tone: "interrupted";
          readonly cast: UnitCast;
          readonly fill?: number;
          readonly feedbackStartedMS: number;
          readonly interrupter?: UnitCastInterrupter;
      };

export type CastTone = CastDisplay["tone"];

type Spellcast = WoWEventMap["UNIT_SPELLCAST_START"];

export type CastEventGuid = Spellcast[1];
export type CastEventBarID = Spellcast[3];

export interface CastIdentity {
    readonly guid?: string;
    readonly barID?: number;
}

export function readCastDisplay(this: void, unit: string) {
    const cast = readUnitCast(unit);
    return cast === undefined ? undefined : presentCast(cast, unit === "player" ? readWorldLatencyMS() : undefined);
}

export function presentCast(
    this: void,
    cast: UnitCast,
    latencyMS?: number,
    interruptible?: boolean,
): Extract<CastDisplay, { kind: "timed" }> {
    const showLock = cast.unit !== "player";
    const locked = showLock && (interruptible === undefined ? readCastLock(cast) === true : !interruptible);
    let nativeLock: Extract<CastDisplay, { kind: "timed" }>["nativeLock"];
    if (showLock && interruptible === undefined && isSecret(cast.notInterruptible))
        nativeLock = { value: cast.notInterruptible };
    const drains = cast.channel && cast.empowerStages === undefined;
    const duration = latencyMS === undefined ? undefined : readCastDurationMS(cast);
    const latency =
        latencyMS === undefined
            ? undefined
            : {
                  milliseconds: latencyMS,
                  fraction: duration === undefined ? undefined : Math.min(1, latencyMS / duration),
                  fromRight: !drains,
              };
    return { kind: "timed", cast, tone: locked ? "locked" : drains ? "channel" : "cast", latency, nativeLock };
}

export function readCastLock(this: void, cast: UnitCast): boolean | undefined {
    return reveal(cast.notInterruptible);
}

function castFillAt(cast: UnitCast, atMS: number): number | undefined {
    const start = reveal(cast.startMS);
    const duration = readCastDurationMS(cast);
    if (start === undefined || duration === undefined) return;
    const elapsed = clamp((atMS - start) / duration, 0, 1);
    return cast.channel && cast.empowerStages === undefined ? 1 - elapsed : elapsed;
}

export function interruptedCast(
    this: void,
    cast: UnitCast,
    atMS?: number,
    interrupter?: UnitCastInterrupter,
): CastDisplay {
    const feedbackStartedMS = castTimeMS();
    return {
        kind: "result",
        tone: "interrupted",
        cast,
        fill: castFillAt(cast, atMS ?? feedbackStartedMS),
        feedbackStartedMS,
        interrupter,
    };
}

function sampleWorldLatency(this: void): number | undefined {
    const [, , , world] = api.GetNetStats();
    return reveal(world);
}

function readWorldLatencyMS(this: void): number | undefined {
    if (typeof api.GetNetStats !== "function") return undefined;
    const [ok, world] = protectNative(sampleWorldLatency);
    if (!ok) return;
    if (typeof world === "number" && Number.isFinite(world) && world >= 0) return Math.round(world);
}

function readCastDurationMS(this: void, cast: UnitCast): number | undefined {
    const start = reveal(cast.startMS);
    const end = reveal(cast.endMS);
    if (typeof start !== "number" || typeof end !== "number") return undefined;
    const duration = end - start;
    if (duration > 0 && Number.isFinite(duration)) return duration;
}

export function readCastIdentity(this: void, guid?: unknown, id?: unknown): CastIdentity {
    const readableGuid = reveal(guid);
    const barID = reveal(id);
    return {
        guid: typeof readableGuid === "string" && readableGuid.length > 0 ? readableGuid : undefined,
        barID: typeof barID === "number" && Number.isFinite(barID) && barID > 0 ? barID : undefined,
    };
}

export function wasChannelInterrupted(
    this: void,
    interrupter?: UnitCastInterrupter,
    complete?: WoWEventMap["UNIT_SPELLCAST_EMPOWER_STOP"][3],
): boolean {
    const completed = reveal(complete);
    if (completed !== undefined) return completed === false;
    const guid = reveal(interrupter);
    return isSecret(interrupter) || (typeof guid === "string" && guid.length > 0);
}

export function castTimeMS(this: void): number {
    return (reveal(api.GetTime()) ?? 0) * 1000;
}
