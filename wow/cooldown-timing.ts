import { api, reveal } from "./native";

export interface CooldownTiming {
    readonly start: number;
    readonly duration: number;
    readonly rate: number;
}

/** Read the active cooldown as ordinary numbers when the client allows it. */
export function readCooldownTiming(this: void, kind: "spell" | "item" | "toy", id: number): CooldownTiming | undefined {
    if (kind === "spell") {
        const info = reveal(api.C_Spell.GetSpellCooldown(id));
        if (info === undefined) return undefined;
        const start = reveal(info.startTime);
        const duration = reveal(info.duration);
        return start !== undefined && duration !== undefined && duration > 0
            ? { start, duration, rate: reveal(info.modRate) ?? 1 } : undefined;
    }
    const [rawStart, rawDuration, active] = api.C_Container.GetItemCooldown(id);
    const start = reveal(rawStart);
    const duration = reveal(rawDuration);
    return reveal(active) === 1 && start !== undefined && duration !== undefined && duration > 0
        ? { start, duration, rate: 1 } : undefined;
}
