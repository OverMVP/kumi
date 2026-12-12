import { isRGB, type RGB } from "../utils/colors";
import { rawField } from "./lua-table";
import { api, reveal, type LuaMultiReturn } from "./native";
import { protectNative } from "./protect";

function itemLevel(value: unknown): number | undefined {
    const level = reveal(value);
    if (typeof level === "number" && Number.isFinite(level) && level > 0) return level;
}

function readInventoryLink(unit: string, slot: number): string | undefined {
    const inventoryLink = api.GetInventoryItemLink;
    if (inventoryLink === undefined) return;
    const [linked, item] = protectNative(inventoryLink, unit, slot);
    if (!linked) return;
    const link = reveal(item);
    if (typeof link === "string" && link.length > 0) return link;
}

function readLinkLevel(link: string): number | undefined {
    const detailedLevel = api.C_Item?.GetDetailedItemLevelInfo;
    if (detailedLevel === undefined) return;
    const [read, level] = protectNative(detailedLevel, link);
    if (read) return itemLevel(level);
}

/** Read the effective item level of the item currently equipped in this inventory slot. */
export function readEquippedItemLevel(this: void, unit: string, slot: number): number | undefined {
    const link = readInventoryLink(unit, slot);
    if (link !== undefined) return readLinkLevel(link);
}

/** Read the quality of the equipped item when the client exposes it. Poor quality is zero. */
export function readEquippedItemQuality(this: void, unit: string, slot: number): number | undefined {
    const qualityByLink = api.C_Item?.GetItemQualityByID;
    if (qualityByLink === undefined) return;
    const link = readInventoryLink(unit, slot);
    if (link === undefined) return;
    const [read, rawQuality] = protectNative(qualityByLink, link);
    if (!read) return;
    const quality = reveal(rawQuality);
    if (typeof quality === "number" && Number.isInteger(quality) && quality >= 0) return quality;
}

function readableColor(read: boolean, rawRed: unknown, rawGreen: unknown, rawBlue: unknown): RGB | undefined {
    if (!read) return;
    const red = reveal(rawRed);
    const green = reveal(rawGreen);
    const blue = reveal(rawBlue);
    if (typeof red !== "number" || typeof green !== "number" || typeof blue !== "number") return;
    const color: RGB = [red, green, blue];
    if (isRGB(color)) return color;
}

/** Read the client's display color for an item's quality. */
export function readItemQualityColor(this: void, quality: number): RGB | undefined {
    const readColor = api.C_Item?.GetItemQualityColor;
    if (readColor === undefined || !Number.isInteger(quality) || quality < 0) return;
    const [read, red, green, blue] = protectNative(readColor, quality);
    return readableColor(read, red, green, blue);
}

/** Read the native Paper Doll color for the average item level. */
export function readItemLevelColor(this: void): RGB | undefined {
    const readColor = reveal(rawField<(this: void) => LuaMultiReturn<[number, number, number]>>(api, "GetItemLevelColor"));
    if (typeof readColor !== "function") return;
    const [read, red, green, blue] = protectNative(readColor);
    return readableColor(read, red, green, blue);
}

function itemLinkName(link: string): string | undefined {
    const opening = link.indexOf("|h[");
    const closing = link.indexOf("]|h");
    if (opening >= 0 && closing > opening + 3) return link.slice(opening + 3, closing);
}

/** Read display data from one accessible link so the name and level refer to the same equipped item. */
export function readEquippedItem(this: void, unit: string, slot: number): { readonly name?: string; readonly level?: number } | undefined {
    const link = readInventoryLink(unit, slot);
    if (link === undefined) return;
    // The readable native hyperlink includes its localized caption, even before item metadata is cached.
    let name = itemLinkName(link);
    const nameByLink = api.C_Item?.GetItemNameByID;
    if (name === undefined && nameByLink !== undefined) {
        const [read, value] = protectNative(nameByLink, link);
        if (read) {
            const text = reveal(value);
            if (typeof text === "string" && text.length > 0) name = text;
        }
    }
    return { name, level: readLinkLevel(link) };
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
