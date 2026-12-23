import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { WoWEventMap } from "./contract";
import { api, isSecret, reveal, revealTable } from "./native";
import { protect } from "./protect";

type SearchKey = WoWEventMap["ITEM_SEARCH_RESULTS_UPDATED"][0];

/** One readable price level or individual buyout, normalized to copper per unit. */
export interface AuctionBuyout {
    readonly price: number;
    /** Available stock at this price. A bid on one item auction ID buys one item. */
    readonly quantity: number;
    /** Reported owners for a price level, or one for a single listing. No identities are read. */
    readonly offers: number;
    /** Exact buyout for the individual auction ID. Only commodity rows can be bought by quantity. */
    readonly amount?: number;
    readonly auctionID?: number;
    /** Set only when the game reports sufficient ownership and variant data for an unambiguous row. */
    readonly identified?: boolean;
}

/** Read the client's completed results only. Never sends a query or requests more pages.
 * Pass the item ID for commodities, or the item key received in ITEM_SEARCH_RESULTS_UPDATED.
 * An incomplete, unavailable or protected result must not replace a prior snapshot. */
export function readAuctionBuyouts(this: void, search: number | SearchKey): Result<OwnedReadonlyArray<AuctionBuyout> | undefined> {
    return readBuyouts(search);
}

/** Indicative offer from a possibly incomplete search. Never carries a purchase identity. */
export interface AuctionPricePreview {
    readonly price: number;
    readonly quantity: number;
    readonly amount?: number;
}

/** Read at most the first limit native rows, even during paging. For display only.
 * A missing or empty preview does not indicate that a search has finished. */
export function readAuctionPricePreview(
    this: void,
    search: number | SearchKey,
    limit: number,
): Result<OwnedReadonlyArray<AuctionPricePreview> | undefined> {
    const result = readBuyouts(search, limit);
    if (!result.ok) return result;
    if (result.value === undefined) return ok(undefined);
    const preview = ownedArray<AuctionPricePreview>();
    for (const row of result.value) {
        preview.push({ price: row.price, quantity: row.quantity, amount: row.amount });
    }
    return ok(preview);
}

function readBuyouts(this: void, search: number | SearchKey, limit?: number): Result<OwnedReadonlyArray<AuctionBuyout> | undefined> {
    const ah = api.C_AuctionHouse;
    if (ah === undefined || isSecret(search)) return fail("Auction results are unavailable");
    return protect(() => {
        const rows = ownedArray<AuctionBuyout>();
        if (typeof search === "number") {
            if (limit === undefined && reveal(ah.HasFullCommoditySearchResults?.(search)) !== true) return;
            const size = reveal(ah.GetNumCommoditySearchResults?.(search));
            if (size === undefined) return;
            const end = limit === undefined ? size : Math.min(size, limit);
            for (let i = 1; i <= end; i++) {
                const row: ReturnType<typeof ah.GetCommoditySearchResultInfo> = revealTable(ah.GetCommoditySearchResultInfo?.(search, i));
                if (row === undefined || reveal(row.itemID) !== search) return;
                const price = reveal(row.unitPrice);
                const units = reveal(row.quantity);
                const mine = reveal(row.numOwnerItems);
                if (price === undefined || units === undefined || isSecret(row.numOwnerItems)) return;
                if (isSecret(row.containsOwnerItem) || isSecret(row.containsAccountItem)) return;
                if (reveal(row.containsOwnerItem) === true && mine === undefined) return;
                if (reveal(row.containsAccountItem) === true && (mine ?? 0) === 0) continue;
                const quantity = units - (mine ?? 0);
                if (quantity <= 0 || price <= 0) continue;
                const owners = reveal(row.totalNumberOfOwners);
                const offers = Math.max(1, (owners ?? 1) - ((mine ?? 0) > 0 ? 1 : 0));
                const identified = reveal(row.containsOwnerItem) === false && reveal(row.containsAccountItem) === false
                    && (mine ?? 0) === 0;
                rows.push({ price, quantity, offers, identified });
            }
        } else {
            const key = revealTable(search);
            if (key === undefined || (limit === undefined && reveal(ah.HasFullItemSearchResults?.(key)) !== true)) return;
            const id = reveal(key.itemID);
            if (id === undefined || isSecret(key.itemLevel) || isSecret(key.itemSuffix) || isSecret(key.battlePetSpeciesID)) return;
            const size = reveal(ah.GetNumItemSearchResults?.(key));
            if (size === undefined) return;
            const end = limit === undefined ? size : Math.min(size, limit);
            for (let i = 1; i <= end; i++) {
                const row: ReturnType<typeof ah.GetItemSearchResultInfo> = revealTable(ah.GetItemSearchResultInfo?.(key, i));
                if (row === undefined) return;
                const item = revealTable(row.itemKey);
                if (item === undefined || reveal(item.itemID) !== id) return;
                if (isSecret(row.containsOwnerItem) || isSecret(row.containsAccountItem) || isSecret(row.buyoutAmount)) return;
                if (row.containsOwnerItem || row.containsAccountItem) continue;
                // The same ID can cover multiple levels, suffixes or pet species.
                // Neither the preview nor the completed price may mix variants.
                const level = reveal(item.itemLevel);
                const suffix = reveal(item.itemSuffix);
                const species = reveal(item.battlePetSpeciesID);
                if (level === undefined || suffix === undefined || species === undefined) return;
                if (level !== key.itemLevel || suffix !== key.itemSuffix || species !== key.battlePetSpeciesID) continue;
                const buyout = reveal(row.buyoutAmount);
                const quantity = reveal(row.quantity);
                if (quantity === undefined) return;
                if (buyout === undefined || buyout <= 0 || quantity <= 0) continue;
                const auctionID = reveal(row.auctionID);
                const identified = auctionID !== undefined && auctionID > 0 && reveal(row.containsOwnerItem) === false
                    && reveal(row.containsAccountItem) === false;
                // Item search groups equally priced auctions. Only one auction ID is actionable.
                // Replication has a separate contract and may return an actual stack total.
                rows.push({ price: buyout, quantity, offers: 1, amount: buyout, auctionID, identified });
            }
        }
        return rows;
    });
}
