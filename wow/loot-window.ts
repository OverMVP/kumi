import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, type Result } from "../src/result";
import { itemIdFromLink } from "./loot-receipt";
import { api, isSecret, reveal } from "./native";
import { protect } from "./protect";

/** An item offered in the loot window. A slot can represent more than one source. */
export interface LootWindowItem {
    readonly slot: number;
    readonly itemId: number;
    readonly link: string;
    readonly name?: string;
    readonly quantity: number;
    readonly source?: string;
    readonly ambiguous: boolean;
}

/** Snapshot readable item slots before auto-loot. An offered item is not proof of receipt. */
export function readLootWindowItems(this: void): Result<OwnedReadonlyArray<LootWindowItem>> {
    const count = api.GetNumLootItems;
    const linkFor = api.GetLootSlotLink;
    const info = api.GetLootSlotInfo;
    const sources = api.GetLootSourceInfo;
    if (count === undefined || linkFor === undefined || info === undefined) return fail("Loot slots are unavailable");
    return protect(() => {
        const items = ownedArray<LootWindowItem>();
        const slots = reveal(count()) ?? 0;
        for (let slot = 1; slot <= slots; slot++) {
            const link = reveal(linkFor(slot));
            if (link === undefined) continue;
            const itemId = itemIdFromLink(link);
            if (itemId === undefined) continue;
            const [, rawName, amount] = info(slot);
            const quantity = reveal(amount);
            if (quantity === undefined || quantity <= 0) continue;
            let source: string | undefined;
            let ambiguous = false;
            if (sources !== undefined) {
                const [first, fromFirst, second] = sources(slot);
                const id = reveal(first);
                const share = reveal(fromFirst);
                ambiguous = isSecret(first) || isSecret(fromFirst) || isSecret(second) || reveal(second) !== undefined ||
                    (share !== undefined && share !== quantity);
                if (!ambiguous && id !== "") source = id;
            }
            items.push({ slot, itemId, link, name: reveal(rawName), quantity, source, ambiguous });
        }
        return items;
    });
}
