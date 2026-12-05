import { api, reveal } from "./native";
import { protectNative } from "./protect";

function itemLevel(value: unknown): number | undefined {
    const level = reveal(value);
    if (typeof level === "number" && Number.isFinite(level) && level > 0) return level;
}

/** Read the effective item level of the item currently equipped in this inventory slot. */
export function readEquippedItemLevel(this: void, unit: string, slot: number): number | undefined {
    const inventoryLink = api.GetInventoryItemLink;
    const detailedLevel = api.C_Item?.GetDetailedItemLevelInfo;
    if (inventoryLink === undefined || detailedLevel === undefined) return;
    const [linked, item] = protectNative(inventoryLink, unit, slot);
    if (!linked) return;
    const link = reveal(item);
    if (typeof link !== "string" || link.length === 0) return;
    const [read, level] = protectNative(detailedLevel, link);
    if (read) return itemLevel(level);
}

/** Read Blizzard's equipped average, excluding items in the player's bags. */
export function readPlayerEquippedItemLevel(this: void): number | undefined {
    const average = api.GetAverageItemLevel;
    if (average === undefined) return;
    const [read, , equipped] = protectNative(average);
    if (read) return itemLevel(equipped);
}

/** Read Blizzard's equipped average for the unit whose native Inspect data is available. */
export function readInspectEquippedItemLevel(this: void, unit: string): number | undefined {
    const average = api.C_PaperDollInfo?.GetInspectItemLevel;
    if (average === undefined) return;
    const [read, equipped] = protectNative(average, unit);
    if (read) return itemLevel(equipped);
}
