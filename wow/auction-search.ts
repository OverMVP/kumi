import type { WoWEventMap } from "./contract";
import { api, isSecret, reveal, revealTable } from "./native";
import { protect } from "./protect";

type ItemKey = WoWEventMap["ITEM_SEARCH_RESULTS_UPDATED"][0];
type ItemRef = { id: number; level: number; suffix: number; pet: number };

function itemInfo(key: ItemRef) {
    const ah = api.C_AuctionHouse;
    const native = revealTable(ah?.MakeItemKey?.(key.id, key.level, key.suffix, key.pet));
    return native ? revealTable(ah.GetItemKeyInfo?.(native)) : undefined;
}

export function auctionSearchReady(this: void) {
    const r = protect(() => reveal(api.C_AuctionHouse?.IsThrottledMessageSystemReady?.()));
    return r.ok && r.value === true;
}

export function auctionSearchComplete(this: void, query: number | ItemKey) {
    if (isSecret(query)) return;
    const r = protect(() => {
        const ah = api.C_AuctionHouse;
        return typeof query === "number"
            ? reveal(ah?.HasFullCommoditySearchResults?.(query))
            : reveal(ah?.HasFullItemSearchResults?.(query));
    });
    return r.ok ? r.value : undefined;
}

export function auctionKeyReady(this: void, key: ItemRef) {
    const result = protect(() => api.C_AuctionHouse?.GetItemKeyInfo === undefined || itemInfo(key) !== undefined);
    return result.ok && result.value;
}

export function sendAuctionSearch(this: void, key: ItemRef) {
    const r = protect(() => {
        const ah = api.C_AuctionHouse;
        const native = revealTable(ah?.MakeItemKey?.(key.id, key.level, key.suffix, key.pet));
        if (!native || !ah?.SendSearchQuery) return false;
        ah.SendSearchQuery(native, [], true);
        return true;
    });
    return r.ok && r.value;
}

export function requestAuctionPage(this: void, query: number | ItemKey): "ready" | "sent" | "failed" {
    if (isSecret(query)) return "failed";
    const result = protect((): "ready" | "sent" | "failed" => {
        const ah = api.C_AuctionHouse;
        if (typeof query === "number") {
            if (!ah?.RequestMoreCommoditySearchResults) return "failed";
            return reveal(ah.RequestMoreCommoditySearchResults(query)) === true ? "ready" : "sent";
        }
        if (!ah?.RequestMoreItemSearchResults) return "failed";
        return reveal(ah.RequestMoreItemSearchResults(query)) === true ? "ready" : "sent";
    });
    return result.ok ? result.value : "failed";
}
