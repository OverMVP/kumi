import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, type Result } from "../src/result";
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
    return {
        slot, kind: "item", itemId,
        name: reveal(item.itemName), link: reveal(item.hyperlink), icon: reveal(item.iconFileID),
        count: reveal(item.stackCount), quality: reveal(item.quality), locked: reveal(item.isLocked),
        filtered: reveal(item.isFiltered), bound: reveal(item.isBound), noVendorValue: reveal(item.hasNoValue),
    };
}

/** Read one physical slot immediately before a slot operation. */
export function readBagSlot(this: void, bag: number, slot: number): Result<BagSlot> {
    if (!whole(bag) || !whole(slot) || slot < 1) return fail("Invalid bag slot");
    return protect(() => {
        const size = reveal(api.C_Container.GetContainerNumSlots(bag));
        return typeof size === "number" && whole(size) && slot <= size
            ? readSlot(bag, slot) : { slot, kind: "unavailable" } as const;
    });
}

/** Read a single container, preserving inaccessible slots separately from empty ones. */
export function readBagContainer(this: void, bag: number): Result<BagContainer | undefined> {
    if (!whole(bag)) return fail("Invalid container ID");
    return protect(() => {
        const size = reveal(api.C_Container.GetContainerNumSlots(bag));
        if (typeof size !== "number" || size < 0 || !whole(size)) return;
        const [free, family] = api.C_Container.GetContainerNumFreeSlots(bag);
        const slots = ownedArray<BagSlot>();
        for (let slot = 1; slot <= size; slot += 1) slots.push(readSlot(bag, slot));
        return { id: bag, size, free: reveal(free), family: reveal(family),
            name: reveal(api.C_Container.GetBagName(bag)), slots };
    });
}
