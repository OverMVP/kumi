import { createElement, type ReadonlyRef, type StyleClass } from "@kumi/core";
import { useAuraPreparation } from "@kumi/wow";
import { Aura, useAuraList, useAuraListProfile, type AuraListOptions } from "kumi/ui";

// Create the two profiles once in the parent that owns all the party rows.
export function usePartyAuraProfiles(template: AuraListOptions["initialize"]) {
    const preparation = useAuraPreparation({ label: "Party auras" });
    const shared = {
        preparation,
        template,
        baseSize: 16,
        layout: () => ({ size: 16, limit: 4, perRow: 4, gap: 2 }),
        placement: () => ({ origin: "TOPLEFT", grow: ["Right", "Down"] } as const),
        plan: () => ({
            filterRevision: 0,
            rules: {
                buffs: { enabled: true, filter: "HELPFUL" },
                debuffs: { enabled: true, filter: "HARMFUL" },
            },
        }),
    };
    return {
        buffs: useAuraListProfile({ ...shared, keys: ["buffs"] }),
        debuffs: useAuraListProfile({ ...shared, keys: ["debuffs"] }),
    };
}

interface PartyAurasProps {
    readonly profiles: ReturnType<typeof usePartyAuraProfiles>;
    readonly styles: Record<"panel" | "buffs" | "debuffs", StyleClass>;
    readonly unit: ReadonlyRef<string | undefined>;
    readonly owner: ReadonlyRef<number>;
    readonly reserve?: boolean;
}

// The parent can reserve the first empty slot before an invitation arrives.
export function PartyAuras({ profiles, styles, unit, owner, reserve }: PartyAurasProps) {
    const member = {
        unit: () => unit.value,
        owner: () => owner.value,
        enabled: () => unit.value !== undefined,
        prepareEmptySlot: () => reserve === true,
    };
    const buffs = useAuraList({ ...member, profile: profiles.buffs });
    const debuffs = useAuraList({ ...member, profile: profiles.debuffs });
    return (
        <div className={styles.panel}>
            <Aura.List source={buffs} className={styles.buffs} />
            <Aura.List source={debuffs} className={styles.debuffs} />
        </div>
    );
}
