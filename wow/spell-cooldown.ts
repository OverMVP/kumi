import { api, reveal, type SecretValue } from "./native";

type SpellCooldownLookup = typeof api.C_Spell.GetSpellCooldown;
type SpellIdentifier = Parameters<SpellCooldownLookup>[0];
type NativeSpellCooldown = Exclude<ReturnType<SpellCooldownLookup>, SecretValue | undefined>;

/** A snapshot containing only readable fields. A restricted field is absent. */
export type ReadableSpellCooldown = Readonly<Partial<NativeSpellCooldown>>;

/** Read the cooldown snapshot for an existing spell, when the client exposes it. */
export function readSpellCooldown(this: void, spell: SpellIdentifier): ReadableSpellCooldown | undefined {
    const spells = api.C_Spell;
    if (spells === undefined) return undefined;
    const read = spells.GetSpellCooldown;
    if (read === undefined) return undefined;
    const info = reveal(read(spell));
    if (info === undefined) return undefined;
    const canAccessTable = api.canaccesstable;
    if (canAccessTable !== undefined) {
        if (!canAccessTable(info)) return undefined;
    } else {
        const isSecretTable = api.issecrettable;
        if (isSecretTable !== undefined && isSecretTable(info)) return undefined;
    }

    return {
        startTime: reveal(info.startTime),
        duration: reveal(info.duration),
        isEnabled: reveal(info.isEnabled),
        isActive: reveal(info.isActive),
        modRate: reveal(info.modRate),
        activeCategory: reveal(info.activeCategory),
        timeUntilEndOfStartRecovery: reveal(info.timeUntilEndOfStartRecovery),
        isOnGCD: reveal(info.isOnGCD),
    };
}
