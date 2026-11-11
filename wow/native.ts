import type { SecretValue, WoWGlobals } from "@kumi/wow-generated";

export type { LuaMultiReturn, SecretValue, WoWGlobals } from "@kumi/wow-generated";

interface TimerHandle {
    Cancel(this: TimerHandle): void;
    IsCancelled(this: TimerHandle): boolean;
}

// Blizzard describes the callback for these functions. The value they return is the timer handle.
type TimerApi = Omit<WoWGlobals["C_Timer"], "NewTimer" | "NewTicker"> & {
    NewTimer(this: void, seconds: number, callback: (this: void, timer: TimerHandle) => void): TimerHandle;
    NewTicker(this: void, seconds: number, callback: (this: void, timer: TimerHandle) => void, iterations?: number): TimerHandle;
};

declare const _G: Omit<WoWGlobals, "C_Timer" | "IsInGroup"> & {
    readonly C_Timer: TimerApi;
    IsInGroup(this: void, category?: number): boolean;
};
declare const issecretvalue: ((this: void, value: unknown) => boolean) | undefined;

/** Direct Lua API. Calls can still be restricted by the client. */
export const api = _G;

export function isSecret(value: unknown): boolean {
    return issecretvalue?.(value) === true;
}

export function reveal<T>(value: T | SecretValue<T>): T | undefined {
    return isSecret(value) ? undefined : value as T;
}
