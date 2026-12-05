import { ownedArray, ownedSet, type OwnedReadonlyArray, type OwnedSet } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { isBagCursorEmpty, readBagContainer, readBagItemDetails, readBagSlot, readEquippedBagIds } from "./bag-containers";
import { canAccessRegion, isCombatLocked, readFrameShown } from "./frame-access";
import type { Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, isSecret, reveal, revealTable } from "./native";
import { protect } from "./protect";

export interface BagVendorOffer {
    readonly bag: number;
    readonly slot: number;
    readonly itemId: number;
    readonly link?: string;
    readonly guid?: string;
    readonly name: string;
    readonly count: number;
    readonly unitPrice: number;
    readonly quality?: number;
}

interface ItemLocationFactory {
    CreateFromBagAndSlot(this: object, bag: number, slot: number): unknown;
}

/** Whether the live merchant panel is displaying a vendor. */
export function isBagMerchantOpen(this: void): boolean {
    const frame = reveal(rawField<Frame>(api, "MerchantFrame"));
    return canAccessRegion(frame) && readFrameShown(frame) === true;
}

/** Use the native pickup, merge or swap action on a verified slot in the merchant view. */
export function pickUpMerchantBagSlot(this: void, bag: number, slot: number, expected?: number): Result<void> {
    if (isCombatLocked() || !isBagMerchantOpen() || isSecret(bag) || !readEquippedBagIds().includes(bag)) {
        return fail("The bag slot is unavailable.");
    }
    const live = readBagSlot(bag, slot);
    if (!live.ok) return live;
    const [rawCursor] = api.GetCursorInfo();
    if (isSecret(rawCursor)) return fail("The cursor is unavailable.");
    const matches = live.value.kind === "item" && live.value.itemId === expected;
    const compatible = rawCursor === "item" ? live.value.kind === "empty" || matches
        : rawCursor === undefined && matches && live.value.locked === false;
    if (!compatible) return fail("The item or cursor changed.");
    return protect(() => api.C_Container.PickupContainerItem(bag, slot));
}

function itemGuid(this: void, bag: number, slot: number) {
    const location = reveal(rawField<ItemLocationFactory>(api, "ItemLocation"));
    if (location === undefined || api.C_Item?.GetItemGUID === undefined) return;
    const result = protect(() => reveal(api.C_Item.GetItemGUID(location.CreateFromBagAndSlot(bag, slot))));
    return result.ok ? result.value : undefined;
}

function canTrade(this: void) {
    const merchant = reveal(rawField<Frame>(api, "MerchantFrame"));
    return !isCombatLocked() && canAccessRegion(merchant) && readFrameShown(merchant) === true &&
        reveal(rawField<number>(merchant, "selectedTab")) === 1 && isBagCursorEmpty();
}

/** Display Blizzard's sale cursor for a slot while the merchant is accepting sales. */
export function showBagSellCursor(this: void, bag: number, slot: number): boolean {
    const result = protect(() => {
        if (isSecret(bag) || isSecret(slot) || !canTrade() || typeof api.C_Container?.ShowContainerSellCursor !== "function") return false;
        api.C_Container.ShowContainerSellCursor(bag, slot);
        return true;
    });
    return result.ok && result.value;
}

export function resetBagSellCursor(this: void): void {
    protect(() => {
        if (isBagCursorEmpty()) api.ResetCursor?.();
    });
}

function refundable(this: void, bag: number, slot: number) {
    const getInfo = api.C_Container.GetContainerItemPurchaseInfo;
    if (typeof getInfo !== "function") return true;
    const raw = getInfo(bag, slot, false);
    if (isSecret(raw)) return true;
    if (raw === undefined) return false;
    const purchase = revealTable(raw);
    return purchase === undefined || (reveal(purchase.refundSeconds) ?? 1) > 0;
}

function ordinaryBag(this: void, bag: number) {
    const [, family] = api.C_Container.GetContainerNumFreeSlots(bag);
    if (reveal(family) !== 0) return false;
    const bags = api.C_Container;
    const excluded = bag === (reveal(api.Enum.BagIndex.Backpack) ?? 0)
        ? reveal(bags.GetBackpackSellJunkDisabled?.())
        : reveal(bags.GetBagSlotFlag?.(bag, api.Enum.BagSlotFlags.ExcludeJunkSell));
    return excluded === false;
}

function readEquipmentSetItemIds(this: void): Result<OwnedSet<number>> {
    return protect(() => {
        const ids = ownedSet<number>();
        const equipment = api.C_EquipmentSet;
        if (equipment === undefined) return ids;
        const sets = revealTable(equipment.GetEquipmentSetIDs());
        if (sets === undefined) throw new Error("Equipment sets are unavailable");
        for (const rawSet of sets as unknown as OwnedReadonlyArray<number>) {
            const set = reveal(rawSet);
            if (set === undefined) throw new Error("An equipment set is unreadable");
            const items = revealTable(equipment.GetItemIDs(set));
            if (items === undefined) throw new Error("Equipment set items are unavailable");
            // Equipment sets are keyed by inventory slot and can have holes.
            for (let slot = 1; slot <= 19; slot += 1) {
                const item = rawField<number>(items, slot);
                if (isSecret(item)) throw new Error("An equipment set item is unreadable");
                if (typeof item === "number" && item > 0) ids.add(item);
            }
        }
        return ids;
    });
}

/** Read the exact current item and quote. Junk mode excludes special bags, quests and refundable purchases. */
export function readBagVendorOffer(this: void, bag: number, slot: number, junkOnly = false): Result<BagVendorOffer | undefined> {
    if (!canTrade() || isSecret(bag) || !readEquippedBagIds().includes(bag)) return ok(undefined);
    const live = readBagSlot(bag, slot);
    if (!live.ok) return live;
    const item = live.value;
    if (item.kind !== "item" || item.locked !== false || item.noVendorValue !== false || item.count === undefined || item.count < 1) {
        return ok(undefined);
    }

    return protect(() => {
        if (refundable(bag, slot)) return;
        if (junkOnly) {
            if (item.quality !== 0 || !ordinaryBag(bag)) return;
            const quest = revealTable(api.C_Container.GetContainerItemQuestInfo(bag, slot));
            if (quest === undefined || reveal(quest.isQuestItem) !== false || reveal(quest.isActive) === true ||
                (reveal(quest.questID) ?? 0) > 0) return;
        }
        const details = readBagItemDetails(item.link ?? item.itemId);
        const price = details.ok ? details.value?.vendorValue : undefined;
        const name = item.name ?? (details.ok ? details.value?.name : undefined);
        if (price === undefined || !Number.isFinite(price) || price <= 0 || name === undefined || item.count === undefined) return;
        return { bag, slot, itemId: item.itemId, link: item.link, guid: itemGuid(bag, slot),
            name, count: item.count, unitPrice: price, quality: item.quality };
    });
}

function sameBagVendorOffer(this: void, expected: BagVendorOffer, current: BagVendorOffer): boolean {
    return expected.bag === current.bag && expected.slot === current.slot && expected.itemId === current.itemId &&
        expected.guid === current.guid && expected.link === current.link && expected.count === current.count &&
        expected.unitPrice === current.unitPrice;
}

/** Request exactly one sale. Revalidate the vendor, cursor and quoted physical slot immediately before the action. */
export function sellBagVendorOffer(this: void, offer: BagVendorOffer, junkOnly = false, stableIdentity = false): Result<void> {
    if (stableIdentity && (offer.guid === undefined || offer.guid === "")) return fail("The client's item identity is unavailable.");
    const current = readBagVendorOffer(offer.bag, offer.slot, junkOnly);
    if (!current.ok) return current;
    if (current.value === undefined || !sameBagVendorOffer(offer, current.value)) {
        return fail("The item or vendor is no longer available.");
    }
    if (junkOnly) {
        const sets = readEquipmentSetItemIds();
        if (!sets.ok) return sets;
        if (sets.value.has(offer.itemId)) return fail("The item belongs to an equipment set.");
    }
    return protect(() => api.C_Container.UseContainerItem(offer.bag, offer.slot));
}

/** Snapshot candidate junk sales. Pass a rule to retain items protected by the caller. */
export function readJunkVendorOffers(this: void, preserve: (this: void, id: number) => boolean) {
    const offers = ownedArray<BagVendorOffer>();
    if (!canTrade()) return ok(offers);
    const sets = readEquipmentSetItemIds();
    if (!sets.ok) return sets;
    for (const id of readEquippedBagIds()) {
        const bag = readBagContainer(id);
        if (!bag.ok || bag.value === undefined || bag.value.family !== 0) continue;
        for (const slot of bag.value.slots) {
            if (slot.kind !== "item" || slot.quality !== 0 || sets.value.has(slot.itemId) || preserve(slot.itemId)) continue;
            const offer = readBagVendorOffer(id, slot.slot, true);
            if (offer.ok && offer.value !== undefined) offers.push(offer.value);
        }
    }
    return ok(offers);
}

/** Observe acknowledgement of the quoted stack without treating an opaque slot as sold. */
export function readBagVendorSoldCount(this: void, offer: BagVendorOffer): number {
    const result = readBagSlot(offer.bag, offer.slot);
    if (!result.ok) return 0;
    const live = result.value;
    if (live.kind === "empty") return offer.count;
    if (live.kind !== "item" || live.itemId !== offer.itemId || live.link !== offer.link || live.count === undefined) return 0;
    return Math.max(0, offer.count - live.count);
}
