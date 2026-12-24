import { auctionSearchReady, auctionKeyReady, sendAuctionSearch, requestAuctionPage } from "../../wow/auction-search";
import { readAuctionBuyouts, readAuctionPricePreview } from "../../wow/auction-buyouts";
import type { WoWEventMap } from "../../wow/contract";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;

loadstring(`
local secret = {}
function issecretvalue(value) return value == secret end
local complete, first, book = false, {itemID=765,quantity=24,unitPrice=700,numOwnerItems=4,containsOwnerItem=true,totalNumberOfOwners=4}, {}
book={first,{itemID=765,quantity=1,unitPrice=2,containsAccountItem=true}}
C_AuctionHouse = {
    HasFullCommoditySearchResults = function() return complete end,
    GetNumCommoditySearchResults = function() return #book end,
    GetCommoditySearchResultInfo = function(id,i) return book[i] end,
    HasFullItemSearchResults = function(item) return item.itemID==765 end,
    GetNumItemSearchResults = function() return 6 end,
    GetItemSearchResultInfo = function(item,i)
        if i>=4 then
            local variant={itemID=item.itemID,itemLevel=i==4 and 62 or 0,itemSuffix=i==5 and 17 or 0,battlePetSpeciesID=i==6 and 9 or 0}
            return {itemKey=variant,quantity=1,auctionID=710+i,buyoutAmount=1,containsOwnerItem=false,containsAccountItem=false}
        end
        return { itemKey=item, quantity=5, auctionID=712, buyoutAmount=i==2 and 0 or 1006, containsOwnerItem=i==3, containsAccountItem=false }
    end,
}
function finishBook() complete=true end
function ownerConflict() first.numOwnerItems=0 first.containsAccountItem=false end
function hideBook() first.unitPrice=secret end
function emptyBook() book={} end
`)();
const pending = readAuctionBuyouts(765);
if (!pending.ok || pending.value !== undefined) error("A partial result is not a quote");
const partial = readAuctionPricePreview(765, 1);
if (!partial.ok || partial.value?.length !== 1 || partial.value[0].quantity !== 20) error("Preview without own supply");
if (readAuctionBuyouts(765).ok === false) error("Partial reads must leave the complete reader intact");
loadstring("finishBook()")();
const ready = readAuctionBuyouts(765);
if (!ready.ok || ready.value?.length !== 1 || ready.value[0].quantity!==20 || ready.value[0].offers!==3) error("Own supply");
loadstring("ownerConflict()")();
const conflict=readAuctionBuyouts(765);
if (!conflict.ok || conflict.value?.[0]?.identified!==false) error("Contradictory ownership cannot authorize a buyout");
loadstring("hideBook()")();
const previewHidden = readAuctionPricePreview(765, 3);
if (!previewHidden.ok || previewHidden.value !== undefined) error("Hidden preview");
const hidden = readAuctionBuyouts(765);
if (!hidden.ok || hidden.value !== undefined) error("A hidden level invalidates the search");
loadstring("emptyBook()")();
const empty = readAuctionBuyouts(765);
if (!empty.ok || empty.value?.length!==0) error("A complete empty response");
const key = {itemID:765, itemLevel:0, itemSuffix:0, battlePetSpeciesID:0} as WoWEventMap["ITEM_SEARCH_RESULTS_UPDATED"][0];
const item = readAuctionBuyouts(key);
if (!item.ok || item.value?.length !== 1 || item.value[0].price !== 1006 || item.value[0].quantity !== 5) {
    error("Item buyout is the cost of one auction, with group stock separate");
}
if (item.value[0].amount!==1006 || item.value[0].auctionID!==712 || !item.value[0].identified) error("Exact lot and variant identity");
const variants = readAuctionPricePreview(key, 6);
if (!variants.ok || variants.value?.length !== 1 || variants.value[0].amount !== 1006) error("Exclude other variants from previews");
if (ready.value[0].identified) error("Mixed ownership must be rechecked before trading");
if (ready.value[0].price !== 700 || ready.value[0].amount !== undefined) error("Keep commodity unit prices unchanged");
loadstring(`
    C_AuctionHouse.HasFullItemSearchResults=function() return true end
    C_AuctionHouse.GetNumItemSearchResults=function() return 2 end
    C_AuctionHouse.GetItemSearchResultInfo=function(k,i)
        return {
            itemKey=k, quantity=i==1 and 283 or 1, auctionID=76643910+i, buyoutAmount=i==1 and 1400 or 1500,
            containsOwnerItem=false, containsAccountItem=false
        }
    end
`)();
const oil = { ...key, itemID: 20747, itemLevel: 50 };
const listed = readAuctionBuyouts(oil);
if (!listed.ok || listed.value?.length !== 2 || listed.value[0].quantity !== 283 || listed.value[0].price !== 1400
    || listed.value[0].amount !== 1400 || listed.value[0].auctionID !== 76643911 || listed.value[1].price !== 1500) {
    error("283 oils at 14 silver still cost 14 silver each");
}
loadstring(`
    C_AuctionHouse.HasFullItemSearchResults=function()return false end
    local getItem = C_AuctionHouse.GetItemSearchResultInfo
    C_AuctionHouse.GetItemSearchResultInfo=function(k,i)
        assert(i<=1, "preview exceeded the native row limit")
        return getItem(k,i)
    end
`)();
const first = readAuctionPricePreview(oil, 1);
if (!first.ok || first.value?.length !== 1 || first.value[0].amount !== 1400 || first.value[0].price !== 1400
    || first.value[0].quantity !== 283) error("Bounded item preview keeps price separate from available stock");
const display = first.value[0] as { auctionID?: number; identified?: boolean };
if (display.auctionID !== undefined || display.identified !== undefined) error("A preview cannot carry trading identity");
const stillPending = readAuctionBuyouts(oil);
if (!stillPending.ok || stillPending.value !== undefined) error("No partial item quote");
loadstring("C_AuctionHouse=nil")();
if (readAuctionBuyouts(765).ok) error("Missing API");

loadstring(`
C_AuctionHouse = {}
C_AuctionHouse.IsThrottledMessageSystemReady = function() return true end
C_AuctionHouse.MakeItemKey = function(id) return {itemID=id} end
C_AuctionHouse.SendSearchQuery = function(key) assert(key.itemID==765) end
C_AuctionHouse.RequestMoreCommoditySearchResults = function(id) return id==765 end
`)();
const herb = { id: 765, level: 0, suffix: 0, pet: 0 };
if (!auctionSearchReady() || !auctionKeyReady(herb) || !sendAuctionSearch(herb)) error("material dispatch");
if (requestAuctionPage(765) !== "ready" || requestAuctionPage(1) !== "sent") error("material paging");
