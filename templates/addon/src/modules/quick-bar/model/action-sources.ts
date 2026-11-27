import type { ActionKind } from "../domain/actions";

export const ACTION_SOURCE_ORDER = ["item", "spell", "toy"] as const;

export const ACTION_SOURCES = {
    item: { tab: "Bags", label: "Bag item" },
    spell: { tab: "Spells", label: "Spell" },
    toy: { tab: "Toys", label: "Toy" },
} as const satisfies Record<ActionKind, { tab: string; label: string }>;
