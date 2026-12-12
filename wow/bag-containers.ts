import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, type Result } from "../src/result";
import { canViewCharacterBank } from "./character-bank-window";
import type { CooldownTiming } from "./cooldown-timing";
import { rawField } from "./lua-table";
import { api, isSecret, reveal, revealTable } from "./native";
import { protect } from "./protect";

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

function readSlot(this: void, bag: number, slot: number): BagSlot {
    const raw = api.C_Container.GetContainerItemInfo(bag, slot);
    if (isSecret(raw)) return { slot, kind: "unavailable" };
    if (raw === undefined) return { slot, kind: "empty" };
    const item = revealTable(raw);
    if (item === undefined) return { slot, kind: "unavailable" };
    const itemId = reveal(item.itemID);
    if (typeof itemId !== "number" || itemId <= 0 || !whole(itemId)) return { slot, kind: "unavailable" };
    const quest = revealTable(api.C_Container.GetContainerItemQuestInfo?.(bag, slot));
    const questId = reveal(quest?.questID);
    const hasQuest = typeof questId === "number" && questId > 0;
    return {
        slot, kind: "item", itemId,
        questItem: hasQuest || reveal(quest?.isQuestItem) === true ? true : undefined,
        startsQuest: hasQuest && reveal(quest?.isActive) === false ? true : undefined,
        name: reveal(item.itemName), link: reveal(item.hyperlink), icon: reveal(item.iconFileID),
        count: reveal(item.stackCount), quality: reveal(item.quality), locked: reveal(item.isLocked),
        filtered: reveal(item.isFiltered), bound: reveal(item.isBound), noVendorValue: reveal(item.hasNoValue),
        newItem: bag >= 0 && bag <= (reveal(api.NUM_TOTAL_EQUIPPED_BAG_SLOTS) ?? 4)
            ? reveal(api.C_NewItems?.IsNewItem?.(bag, slot)) : undefined,
    };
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
    const result = protect(() => {
        if (typeof api.C_Container?.GetContainerItemCooldown !== "function") return;
        const [rawStart, rawDuration, rawEnabled] = api.C_Container.GetContainerItemCooldown(bag, slot);
        const start = reveal(rawStart);
        const duration = reveal(rawDuration);
        if (reveal(rawEnabled) === 1 && start !== undefined && duration !== undefined && duration > 0) {
            return { start, duration, rate: 1 };
        }
    });
    return result.ok ? result.value : undefined;
}

/** Read a single container, preserving inaccessible slots separately from empty ones. */
export function readBagContainer(this: void, bag: number): Result<BagContainer | undefined> {
    if (!whole(bag)) return fail("Invalid container ID");
    return protect(() => {
        const size = bagSize(bag);
        if (size === undefined) return;
        const [free, family] = api.C_Container.GetContainerNumFreeSlots(bag);
        const slots = ownedArray<BagSlot>();
        for (let slot = 1; slot <= size; slot += 1) slots.push(readSlot(bag, slot));
        return { id: bag, size, free: reveal(free), family: reveal(family),
            name: reveal(api.C_Container.GetBagName(bag)), slots };
    });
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
        const [name, , , level, , , , , equipmentSlot, , vendorValue, itemClass, subclass, , expansion, , craftingReagent] =
            api.C_Item.GetItemInfo(item);
        const title = reveal(name);
        if (title === undefined) return;
        return { name: title, level: reveal(level), equipmentSlot: reveal(equipmentSlot), vendorValue: reveal(vendorValue),
            itemClass: reveal(itemClass), subclass: reveal(subclass), expansion: reveal(expansion), craftingReagent: reveal(craftingReagent) };
    });
}

/** Ask the client to populate the item cache. Observe ITEM_DATA_LOAD_RESULT for completion. */
export function requestBagItemDetails(this: void, id: number): Result<void> {
    if (!whole(id) || id <= 0) return fail("Invalid item ID");
    return protect(() => api.C_Item.RequestLoadItemDataByID(id));
}
