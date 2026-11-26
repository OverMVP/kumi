import { api, reveal, type SecretValue } from "./native";

type VisitAction = (this: void, id: number, label?: string) => boolean;

function validId(id: number | undefined): id is number {
    return typeof id === "number" && id > 0 && id <= 2147483647 && Math.floor(id) === id;
}

function readCount(value: number | SecretValue<number> | undefined): number {
    const count = reveal(value);
    return typeof count === "number" && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

function readTable<Table extends object>(input: Table | SecretValue<Table> | undefined): Table | undefined {
    const table = reveal(input);
    if (table === undefined || typeof table !== "object") return undefined;
    const canAccess = api.canaccesstable;
    if (canAccess !== undefined) return canAccess(table) ? table : undefined;
    const isRestricted = api.issecrettable;
    return isRestricted !== undefined && isRestricted(table) ? undefined : table;
}

/** Resolve an item without loading uncached item details. */
export function readItemId(this: void, item: string | number): number | undefined {
    const id = reveal(api.C_Item.GetItemInfoInstant(item)[0]);
    return validId(id) ? id : undefined;
}

/** Visit readable bag items in slot order. Return false from the visitor to stop. */
export function visitBagItems(this: void, visit: (this: void, id: number, link?: string) => boolean): void {
    const containers = api.C_Container;
    const bagLimit = reveal(api.NUM_TOTAL_EQUIPPED_BAG_SLOTS);
    const lastBag = bagLimit !== undefined && Number.isFinite(bagLimit) ? bagLimit : 5;
    for (let bag = 0; bag <= lastBag; bag += 1) {
        const slots = readCount(containers.GetContainerNumSlots(bag));
        for (let slot = 1; slot <= slots; slot += 1) {
            const item = readTable(containers.GetContainerItemInfo(bag, slot));
            if (item === undefined) continue;
            const id = reveal(item.itemID);
            if (validId(id) && !visit(id, reveal(item.hyperlink))) return;
        }
    }
}

/** Visit collected toys currently listed by the client's Toy Box filter. */
export function visitCollectedToys(this: void, visit: VisitAction): void {
    const book = api.C_ToyBox;
    if (book === undefined) return;
    const count = readCount(book.GetNumFilteredToys());
    for (let index = 1; index <= count; index += 1) {
        const id = reveal(book.GetToyFromIndex(index));
        if (!validId(id) || reveal(api.PlayerHasToy(id)) !== true) continue;
        const [, name] = book.GetToyInfo(id);
        if (!visit(id, reveal(name))) return;
    }
}

function visitFlyout(id: number, visit: VisitAction): boolean {
    const readInfo = api.GetFlyoutInfo;
    const readSlot = api.GetFlyoutSlotInfo;
    if (readInfo === undefined || readSlot === undefined) return true;
    const [, , size, known] = readInfo(id);
    if (reveal(known) !== true) return true;
    const count = readCount(size);
    for (let slot = 1; slot <= count; slot += 1) {
        const [spell, override, learned, name] = readSlot(id, slot);
        if (reveal(learned) !== true) continue;
        const spellId = reveal(override) ?? reveal(spell);
        if (validId(spellId) && !visit(spellId, reveal(name))) return false;
    }
    return true;
}

/** Visit visible, active player spellbook entries and learned flyout spells. */
export function visitPlayerSpells(this: void, visit: VisitAction): void {
    const book = api.C_SpellBook;
    const bank = api.Enum.SpellBookSpellBank.Player;
    const types = api.Enum.SpellBookItemType;
    const lines = readCount(book.GetNumSpellBookSkillLines());
    for (let line = 1; line <= lines; line += 1) {
        const info = readTable(book.GetSpellBookSkillLineInfo(line));
        if (info === undefined || reveal(info.shouldHide) === true) continue;
        const offset = reveal(info.itemIndexOffset) ?? 0;
        const count = readCount(info.numSpellBookItems);
        for (let index = 1; index <= count; index += 1) {
            const entry = readTable(book.GetSpellBookItemInfo(offset + index, bank));
            if (entry === undefined || reveal(entry.isOffSpec) === true || reveal(entry.isPassive) === true) continue;
            const type = reveal(entry.itemType);
            if (type === types.Spell) {
                const spell = reveal(entry.spellID);
                if (validId(spell) && !visit(spell, reveal(entry.name))) return;
            } else if (type === types.Flyout) {
                const flyout = reveal(entry.actionID);
                if (validId(flyout) && !visitFlyout(flyout, visit)) return;
            }
        }
    }
}
