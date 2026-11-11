import type { Cancel, CVars, Result } from "../src";
import type { WoWEventMap } from "@kumi/wow-generated";
import type { WoWCVarSchema } from "./cvar-schema";

export { wowCVarSchema } from "./cvar-schema";
export type { WoWCVarName, WoWCVarSchema, WoWCVarValue } from "./cvar-schema";

export interface PartyApi {
    inGroup: (this: void, category?: number) => boolean;
    isLeader: (this: void) => boolean;
    isAssistant: (this: void) => boolean;
    readyCheck: (this: void) => void;
    countdown: (this: void, seconds: number) => boolean;
}

export interface WoWApi {
    now: (this: void) => number;
    inCombat: (this: void) => boolean;
    spellIcon: (this: void, spellId: number) => number | undefined;
    cvars: CVars<WoWCVarSchema>;
    party: PartyApi;
}

export type { WoWEventMap };
export type WoWEvent = keyof WoWEventMap;

export interface EventScope {
    onDispose: (this: void, stop: Cancel) => Result<(this: void) => boolean>;
    isActive: (this: void) => boolean;
}

export interface EventOptions {
    label?: string;
    unit?: string;
    units?: string[];
    coalesce?: "frame" | number;
}

export interface EventApi {
    on: <E extends WoWEvent>(this: void, scope: EventScope, event: E,
        handler: (this: void, ...payload: WoWEventMap[E]) => void, options?: EventOptions) => Result<Cancel>;
}
