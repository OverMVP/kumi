
import type { RuntimeScope } from "@kumi/core";
import { api, luaString, readableApi, readItemId, visitBagItems, visitCollectedToys, visitPlayerSpells, type EventApi } from "@kumi/wow";
import { reportNativeError } from "../../../shared/api/errors";
import { actionIcon, validateAction } from "./actions";
import { actionId, parseActionId, type Action, type ActionKind } from "../model/state";

export interface SearchResult extends Action {
    readonly name: string;
    readonly icon: number;
}

const limit = 4;

function getName(kind: ActionKind, id: number): string | undefined {
    if (kind === "spell") return api.C_Spell.GetSpellInfo(id)?.name;
    return api.C_Item.GetItemNameByID(id);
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

    function visit(id: number, label?: string) {
        add(id, label);
        return matches.length < limit;
    }

    if (kind === "item") {
        visitBagItems((id, link) => visit(id, link === undefined ? undefined : luaString.match(link, "|h%[(.-)%]|h")));
        if (matches.length === 0) {
            const id = readItemId(text);
            if (id !== undefined && validateAction({ kind, id }).ok) add(id, getName(kind, id) ?? text);
        }
        return matches;
    }

    if (kind === "toy") {
        visitCollectedToys(visit);
        // An exact name or ID still works when Blizzard's Toy Box filters hide it.
        const id = readItemId(text);
        if (id !== undefined && readableApi.PlayerHasToy(id) === true) add(id);
        return matches;
    }

    const exactSpell = api.C_Spell.GetSpellInfo(text)?.spellID;
    if (actionId(exactSpell) && api.C_SpellBook.IsSpellKnownOrInSpellBook(exactSpell) === true) add(exactSpell);
    if (matches.length < limit) visitPlayerSpells(visit);
    return matches;
}

export function observeSearchCatalog(events: EventApi, scope: RuntimeScope, refresh: (this: void) => void) {
    for (const event of ["BAG_UPDATE_DELAYED", "TOYS_UPDATED", "SPELLS_CHANGED", "GET_ITEM_INFO_RECEIVED"] as const) {
        const subscribed = events.on(scope, event, refresh);
        if (!subscribed.ok) reportNativeError(subscribed.reason);
    }
}
