import { rawField } from "./lua-table";
import { api, isSecret, reveal } from "./native";

/** One localized CHAT_MSG_LOOT receipt for the player, with a line ID when readable. */
export interface LootReceipt {
    readonly itemId: number;
    readonly name?: string;
    readonly quantity: number;
    readonly line?: number;
}

export function itemIdFromLink(text: string): number | undefined {
    const start = text.indexOf("|Hitem:");
    if (start < 0) return;
    const item = text.slice(start + "|Hitem:".length);
    const id = Number(item.split(":")[0].split("|")[0]);
    return Number.isInteger(id) && id > 0 ? id : undefined;
}

function lootQuantity(message: string, format: string, linkEnd: number, multiple: boolean): number | undefined {
    const template = format.replace("%1$s", "%s").replace("%2$d", "%d");
    const link = template.indexOf("%s");
    if (link < 0 || !message.startsWith(template.slice(0, link))) return;
    const tail = template.slice(link + 2);
    const actual = message.slice(linkEnd);
    if (!multiple) return actual === tail ? 1 : undefined;
    const count = tail.indexOf("%d");
    if (count < 0) return;
    const prefix = tail.slice(0, count);
    const suffix = tail.slice(count + 2);
    if (!actual.startsWith(prefix) || !actual.endsWith(suffix)) return;
    const quantity = Number(actual.slice(prefix.length, actual.length - suffix.length));
    return Number.isInteger(quantity) && quantity > 0 ? quantity : undefined;
}

function match(text: string, end: number, key: string, multiple: boolean) {
    const template = reveal(rawField<string>(api, key));
    if (template !== undefined) return lootQuantity(text, template, end, multiple);
}

/** Match a localized personal item message. A receipt alone does not identify the loot source. */
export function readLootReceipt(this: void, message: string, lineId: number, senderGuid: string): LootReceipt | undefined {
    const text = reveal(message);
    const guid = reveal(senderGuid);
    if (text === undefined || isSecret(senderGuid)) return;
    if (guid?.startsWith("Player-") === true && guid !== reveal(api.UnitGUID("player"))) return;
    const itemId = itemIdFromLink(text);
    const openMarker = text.indexOf("|h");
    const finalMarker = openMarker < 0 ? -1 : text.indexOf("|h", openMarker + 2);
    if (itemId === undefined || finalMarker < 0) return;
    const uncoloredEnd = finalMarker + 2;
    const end = text.slice(uncoloredEnd, uncoloredEnd + 2) === "|r" ? uncoloredEnd + 2 : uncoloredEnd;
    const quantity = match(text, end, "LOOT_ITEM_SELF_MULTIPLE", true)
        ?? match(text, end, "LOOT_ITEM_SELF", false)
        ?? match(text, end, "LOOT_ITEM_PUSHED_SELF_MULTIPLE", true)
        ?? match(text, end, "LOOT_ITEM_PUSHED_SELF", false);
    if (quantity === undefined) return;
    const label = text.slice(openMarker + 2, finalMarker);
    const name = label.startsWith("[") && label.endsWith("]") ? label.slice(1, -1) : label;
    const line = reveal(lineId);
    return { itemId, quantity, name: name !== "" ? name : undefined, line: line !== undefined && line > 0 ? line : undefined };
}
