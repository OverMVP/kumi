
import type { RuntimeScope } from "@kumi/core";
import { api, luaString, reveal, type EventApi } from "@kumi/wow";
import { reportNativeError } from "../../../shared/api/errors";
import { actionIcon, validateAction } from "./actions";
import { actionId, parseActionId, type Action, type ActionKind } from "../model/state";

export interface SearchResult extends Action {
    readonly name: string;
    readonly icon: number;
}

const limit = 4;

function getName(kind: ActionKind, id: number): string | undefined {
    if (kind === "spell") return reveal(api.C_Spell.GetSpellInfo(id)?.name);
    return reveal(api.C_Item.GetItemNameByID(id));
}

/** Read the game catalog only while the action editor is searching. */
export function searchActions(kind: ActionKind, query: string): SearchResult[] {
    const text = query.trim();
    const matches: SearchResult[] = [];
    if (text === "") return matches;

    const exactId = parseActionId(text);
    if (exactId !== undefined) {
        const action = { kind, id: exactId };
        if (validateAction(action).ok) {
            const name = getName(kind, exactId) ?? kind + " #" + String(exactId);
            matches.push({ kind, id: exactId, name, icon: actionIcon(action) });
        }
        return matches;
    }

    const needle = text.toLowerCase();
    const seen = new Set<number>();
    function add(id: number | undefined, label?: string) {
        if (!actionId(id) || seen.has(id) || matches.length >= limit) return;
        const name = label ?? getName(kind, id);
        if (name === undefined || !name.toLowerCase().includes(needle)) return;
        seen.add(id);
        matches.push({ kind, id, name, icon: actionIcon({ kind, id }) });
    }

    if (kind === "item") {
        const lastBag = reveal(api.NUM_TOTAL_EQUIPPED_BAG_SLOTS) ?? 5;
        for (let bag = 0; bag <= lastBag && matches.length < limit; bag += 1) {
            const entries = reveal(api.C_Container.GetContainerNumSlots(bag)) ?? 0;
            for (let index = 1; index <= entries && matches.length < limit; index += 1) {
                const item = reveal(api.C_Container.GetContainerItemInfo(bag, index));
                const id = reveal(item?.itemID);
                if (!actionId(id)) continue;
                const link = reveal(item?.hyperlink);
                add(id, link === undefined ? undefined : luaString.match(link, "|h%[(.-)%]|h"));
            }
        }
        if (matches.length === 0) {
            const [item] = api.C_Item.GetItemInfoInstant(text);
            const id = reveal(item);
            if (actionId(id) && validateAction({ kind, id }).ok) add(id, getName(kind, id) ?? text);
        }
        return matches;
    }

    if (kind === "toy") {
        const book = api.C_ToyBox;
        if (book !== undefined) {
            const count = reveal(book.GetNumFilteredToys()) ?? 0;
            for (let index = 1; index <= count && matches.length < limit; index += 1) {
                const toy = reveal(book.GetToyFromIndex(index));
                if (!actionId(toy) || reveal(api.PlayerHasToy(toy)) !== true) continue;
                const [, name] = book.GetToyInfo(toy);
                add(toy, reveal(name));
            }
        }
        // A known exact name or ID still works when Blizzard's Toy Box filters hide it.
        const [item] = api.C_Item.GetItemInfoInstant(text);
        const toy = reveal(item);
        if (actionId(toy) && reveal(api.PlayerHasToy(toy)) === true) add(toy);
        return matches;
    }

    const exactSpell = reveal(api.C_Spell.GetSpellInfo(text)?.spellID);
    if (actionId(exactSpell) && reveal(api.C_SpellBook.IsSpellKnownOrInSpellBook(exactSpell)) === true) add(exactSpell);
    const bank = api.Enum.SpellBookSpellBank.Player;
    const types = api.Enum.SpellBookItemType;
    const lines = reveal(api.C_SpellBook.GetNumSpellBookSkillLines()) ?? 0;
    for (let line = 1; line <= lines && matches.length < limit; line += 1) {
        const info = reveal(api.C_SpellBook.GetSpellBookSkillLineInfo(line));
        if (info === undefined || reveal(info.shouldHide) === true) continue;
        const offset = reveal(info.itemIndexOffset) ?? 0;
        const count = reveal(info.numSpellBookItems) ?? 0;
        for (let index = 1; index <= count && matches.length < limit; index += 1) {
            const entry = reveal(api.C_SpellBook.GetSpellBookItemInfo(offset + index, bank));
            if (entry === undefined || reveal(entry.isOffSpec) === true || reveal(entry.isPassive) === true) continue;
            const type = reveal(entry.itemType);
            if (type === types.Spell) add(reveal(entry.spellID), reveal(entry.name));
            if (type === types.Flyout) {
                const id = reveal(entry.actionID);
                const flyoutInfo = api.GetFlyoutInfo;
                const flyoutSlot = api.GetFlyoutSlotInfo;
                if (!actionId(id) || flyoutInfo === undefined || flyoutSlot === undefined) continue;
                const [, , size, known] = flyoutInfo(id);
                const length = reveal(size) ?? 0;
                if (reveal(known) !== true) continue;
                for (let slot = 1; slot <= length && matches.length < limit; slot += 1) {
                    const [spell, override, learned, name] = flyoutSlot(id, slot);
                    if (reveal(learned) === true) add(reveal(override) ?? reveal(spell), reveal(name));
                }
            }
        }
    }
    return matches;
}

export function observeSearchCatalog(events: EventApi, scope: RuntimeScope, refresh: (this: void) => void) {
    for (const event of ["BAG_UPDATE_DELAYED", "TOYS_UPDATED", "SPELLS_CHANGED", "GET_ITEM_INFO_RECEIVED"] as const) {
        const subscribed = events.on(scope, event, refresh);
        if (!subscribed.ok) reportNativeError(subscribed.reason);
    }
}
