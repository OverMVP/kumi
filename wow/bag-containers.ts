import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { canViewCharacterBank } from "./character-bank-window";
import type { CooldownTiming } from "./cooldown-timing";
import { rawField } from "./lua-table";
import { api, isSecret, reveal, revealTable } from "./native";
import { protect, protectNative, protectResult } from "./protect";

interface ItemLocationFactory {
    CreateFromBagAndSlot(this: object, bag: number, slot: number): unknown;
}

/** A transient native location and the readable GUID of the stack currently occupying this slot.
 * Resolve it immediately before use. A location by itself does not identify a stack after a bag update. */
export function readBagItemLocation(this: void, bag: number, slot: number): { readonly location: unknown; readonly guid: string } | undefined {
    if (!whole(bag) || !whole(slot) || slot < 1) return;
    const factory = reveal(rawField<ItemLocationFactory>(api, "ItemLocation"));
    if (factory === undefined || api.C_Item?.GetItemGUID === undefined) return;
    const result = protect(() => {
        const location = factory.CreateFromBagAndSlot(bag, slot);
        if (isSecret(location) || location === undefined) return;
        const guid = reveal(api.C_Item.GetItemGUID(location));
        return guid === undefined || guid === "" ? undefined : { location, guid };
    });
    return result.ok ? result.value : undefined;
}

export interface BagItemSlot {
    readonly slot: number;
    readonly kind: "item";
    readonly itemId: number;
    readonly name?: string;
    readonly link?: string;
    readonly icon?: number;
    readonly count?: number;
    readonly quality?: number;
    readonly locked?: boolean;
    readonly filtered?: boolean;
    readonly bound?: boolean;
    readonly noVendorValue?: boolean;
    readonly newItem?: boolean;
    /** The client marks this slot as related to a quest. */
    readonly questItem?: true;
    /** The slot offers a quest that the current character has not accepted. */
    readonly startsQuest?: true;
}

export type BagSlot = BagItemSlot | {
    readonly slot: number;
    readonly kind: "empty" | "unavailable";
};

export interface BagContainer {
    readonly id: number;
    readonly size: number;
    readonly free?: number;
    readonly family?: number;
    readonly name?: string;
    readonly slots: OwnedReadonlyArray<BagSlot>;
}

export interface BagItemDetails {
    readonly quality?: number;
    readonly name: string;
    readonly level?: number;
    readonly equipmentSlot?: string;
    readonly itemClass?: number;
    readonly subclass?: number;
    readonly expansion?: number;
    readonly vendorValue?: number;
    readonly craftingReagent?: boolean;
}

function whole(this: void, value: number): boolean {
    return !isSecret(value) && Number.isFinite(value) && Math.floor(value) === value;
}

function missing(slot: number, kind: "empty" | "unavailable", previous?: BagSlot): BagSlot {
    if (previous?.kind === kind && previous.slot === slot) return previous;
    return { slot, kind };
}

function readSlot(this: void, bag: number, slot: number, previous?: BagSlot): BagSlot {
    const raw = api.C_Container.GetContainerItemInfo(bag, slot);
    if (isSecret(raw)) return missing(slot, "unavailable", previous);
    if (raw === undefined) return missing(slot, "empty", previous);
    const item = revealTable(raw);
    if (item === undefined) return missing(slot, "unavailable", previous);
    const itemId = reveal(item.itemID);
    if (typeof itemId !== "number" || itemId <= 0 || !whole(itemId)) return missing(slot, "unavailable", previous);
    const quest = revealTable(api.C_Container.GetContainerItemQuestInfo?.(bag, slot));
    const questId = reveal(quest?.questID);
    const hasQuest = typeof questId === "number" && questId > 0;
    const questItem = hasQuest || reveal(quest?.isQuestItem) === true ? true : undefined;
    const startsQuest = hasQuest && reveal(quest?.isActive) === false ? true : undefined;
    const name = reveal(item.itemName), link = reveal(item.hyperlink), icon = reveal(item.iconFileID);
    const count = reveal(item.stackCount), quality = reveal(item.quality), locked = reveal(item.isLocked);
    const filtered = reveal(item.isFiltered), bound = reveal(item.isBound), noVendorValue = reveal(item.hasNoValue);
    const newItem = bag >= 0 && bag <= (reveal(api.NUM_TOTAL_EQUIPPED_BAG_SLOTS) ?? 4)
        ? reveal(api.C_NewItems?.IsNewItem?.(bag, slot)) : undefined;
    if (previous?.kind === "item" && previous.slot === slot && previous.itemId === itemId && previous.name === name
        && previous.link === link && previous.icon === icon && previous.count === count && previous.quality === quality
        && previous.locked === locked && previous.filtered === filtered && previous.bound === bound
        && previous.noVendorValue === noVendorValue && previous.newItem === newItem
        && previous.questItem === questItem && previous.startsQuest === startsQuest) return previous;
    // A wide Lua constructor reserves room for every field, including missing ones.
    const next: { -readonly [K in keyof BagItemSlot]: BagItemSlot[K] } = { slot, kind: "item", itemId, count };
    if (name !== undefined) next.name = name;
    if (link !== undefined) next.link = link;
    if (icon !== undefined) next.icon = icon;
    if (quality !== undefined) next.quality = quality;
    if (locked !== undefined) next.locked = locked;
    if (filtered !== undefined) next.filtered = filtered;
    if (bound !== undefined) next.bound = bound;
    if (noVendorValue !== undefined) next.noVendorValue = noVendorValue;
    if (newItem !== undefined) next.newItem = newItem;
    if (questItem !== undefined) next.questItem = questItem;
    if (startsQuest !== undefined) next.startsQuest = startsQuest;
    return next;
}

function bagSize(this: void, bag: number): number | undefined {
    const size = reveal(api.C_Container.GetContainerNumSlots(bag));
    if (typeof size !== "number" || size < 0 || !whole(size)) return;
    if (bag !== readKeyringBagId()) return size;
    const getSize = reveal(rawField<(this: void) => number>(api, "GetKeyRingSize"));
    const available = reveal(getSize?.());
    if (available !== undefined && whole(available) && available >= 0) return Math.min(available, size);
    // Forever exposes the next row of four after the last filled key slot.
    let last = size;
    while (last > 0 && readSlot(bag, last).kind === "empty") last -= 1;
    return Math.min(size, last - last % 4 + 4);
}

/** @internal Called inside the sort request's protected boundary. No presentation snapshot is needed. */
export function checkBagSortSlots(this: void, bag: number): Result<void> {
    const size = bagSize(bag);
    if (size === undefined) return fail("A container is unavailable.");
    for (let slot = 1; slot <= size; slot++) {
        const raw = api.C_Container.GetContainerItemInfo(bag, slot);
        if (isSecret(raw)) return fail("Wait for the current inventory changes to finish.");
        if (raw === undefined) continue;
        const item = revealTable(raw);
        const id = reveal(item?.itemID);
        if (typeof id !== "number" || id <= 0 || !whole(id) || reveal(item?.isLocked) !== false)
            return fail("Wait for the current inventory changes to finish.");
    }
    return ok(undefined);
}

/** Read one physical slot immediately before a slot operation. */
export function readBagSlot(this: void, bag: number, slot: number): Result<BagSlot> {
    if (!whole(bag) || !whole(slot) || slot < 1) return fail("Invalid bag slot");
    return protect(() => {
        const size = bagSize(bag);
        return size !== undefined && slot <= size
            ? readSlot(bag, slot) : { slot, kind: "unavailable" } as const;
    });
}

/** Read an active cooldown from its real container address. */
export function readBagSlotCooldown(this: void, bag: number, slot: number): CooldownTiming | undefined {
    if (!whole(bag) || !whole(slot) || slot < 1) return;
    const [success, timing] = protectNative(readCooldown, bag, slot);
    if (success) return timing;
}

function readCooldown(bag: number, slot: number) {
    if (typeof api.C_Container?.GetContainerItemCooldown !== "function") return;
    const [rawStart, rawDuration, rawEnabled] = api.C_Container.GetContainerItemCooldown(bag, slot);
    const start = reveal(rawStart);
    const duration = reveal(rawDuration);
    if (reveal(rawEnabled) === 1 && start !== undefined && duration !== undefined && duration > 0) {
        return { start, duration, rate: 1 };
    }
}

/** Read a single container, preserving inaccessible slots separately from empty ones. */
export function readBagContainer(this: void, bag: number): Result<BagContainer | undefined> {
    return readBagContainerDelta(bag);
}

/** Re-read a container, sharing unchanged slots and returning the previous snapshot when nothing changed. */
export function readBagContainerDelta(this: void, bag: number, previous?: BagContainer): Result<BagContainer | undefined> {
    if (!whole(bag)) return fail("Invalid container ID");
    return protectResult(readContainer, bag, previous);
}

function readContainer(bag: number, previous: BagContainer | undefined): Result<BagContainer | undefined> {
    const size = bagSize(bag);
    if (size === undefined) return ok(undefined);
    const [rawFree, rawFamily] = api.C_Container.GetContainerNumFreeSlots(bag);
    const free = reveal(rawFree), family = reveal(rawFamily);
    const prior = previous?.id === bag ? previous : undefined;
    let slots: OwnedArray<BagSlot> | undefined = prior?.size === size ? undefined : ownedArray<BagSlot>();
    for (let slot = 1; slot <= size; slot += 1) {
        const old = prior?.slots[slot - 1];
        const next = readSlot(bag, slot, old);
        if (slots === undefined && old !== next) {
            slots = ownedArray<BagSlot>();
            for (let i = 0; i < slot - 1; i++) slots.push(prior!.slots[i]);
        }
        if (slots !== undefined) slots.push(next);
    }
    const name = reveal(api.C_Container.GetBagName(bag));
    if (slots === undefined && prior && prior.free === free && prior.family === family && prior.name === name) return ok(prior);
    return ok({ id: bag, size, free, family, name, slots: slots ?? prior!.slots });
}

/** Snapshot the player's equipped bag indices, including the reagent bag where available. */
export function readEquippedBagIds(this: void): OwnedReadonlyArray<number> {
    const ids = ownedArray<number>();
    const first = reveal(api.Enum.BagIndex.Backpack) ?? 0;
    const last = reveal(api.NUM_TOTAL_EQUIPPED_BAG_SLOTS) ?? reveal(api.Enum.BagIndex.ReagentBag) ?? first + 4;
    for (let id = first; id <= last; id += 1) ids.push(id);
    return ids;
}

/** Read the client's keyring container ID on game variants that provide one. */
export function readKeyringBagId(this: void): number | undefined {
    return reveal(api.Enum?.BagIndex?.Keyring);
}

/** Whether no spell, item, macro, or other payload is currently on the cursor. */
export function isBagCursorEmpty(this: void): boolean {
    const [kind] = api.GetCursorInfo();
    return !isSecret(kind) && kind === undefined;
}

/** Read personal bank tabs only while the client exposes the current banking session. */
export function readCharacterBankBagIds(this: void): Result<OwnedReadonlyArray<number> | undefined> {
    return protect(() => {
        const bankType = api.Enum.BankType.Character;
        if (!canViewCharacterBank()) return;
        const ids = ownedArray<number>();
        const purchased = revealTable(api.C_Bank.FetchPurchasedBankTabIDs?.(bankType));
        if (purchased !== undefined) {
            for (const raw of purchased as unknown as OwnedReadonlyArray<number>) {
                const id = reveal(raw);
                if (typeof id === "number" && whole(id)) ids.push(id);
            }
        } else {
            const indices = api.Enum.BagIndex;
            for (let tab = 1; tab <= 9; tab += 1) {
                const id = reveal(rawField<number>(indices, "CharacterBankTab_" + String(tab)));
                if (id !== undefined && (reveal(api.C_Container.GetContainerNumSlots(id)) ?? 0) > 0) ids.push(id);
            }
        }
        return ids;
    });
}

/** Look up cached item details without waiting for a client data load. */
export function readBagItemDetails(this: void, item: number | string): Result<BagItemDetails | undefined> {
    if (isSecret(item)) return fail("Item is unavailable");
    return protect(() => {
        const [name, , quality, level, , , , , equipmentSlot, , vendorValue, itemClass, subclass, , expansion, , craftingReagent] =
            api.C_Item.GetItemInfo(item);
        const title = reveal(name);
        if (title === undefined) return;
        return { name: title, quality: reveal(quality), level: reveal(level), equipmentSlot: reveal(equipmentSlot), vendorValue: reveal(vendorValue),
            itemClass: reveal(itemClass), subclass: reveal(subclass), expansion: reveal(expansion), craftingReagent: reveal(craftingReagent) };
    });
}

/** Ask the client to populate the item cache. Observe ITEM_DATA_LOAD_RESULT for completion. */
export function requestBagItemDetails(this: void, id: number): Result<void> {
    if (!whole(id) || id <= 0) return fail("Invalid item ID");
    return protect(() => api.C_Item.RequestLoadItemDataByID(id));
}
