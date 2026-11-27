import type { RuntimeScope } from "@kumi/core";
import { api, luaString, visitBagItems, type EventApi } from "@kumi/wow";
import { reportNativeError } from "../../../shared/api/errors";

export { readItemId, visitCollectedToys, visitPlayerSpells } from "@kumi/wow";

export function readSpellId(this: void, text: string): number | undefined {
    return api.C_Spell.GetSpellInfo(text)?.spellID;
}

export function visitBagNames(this: void, visit: (this: void, id: number, label?: string) => boolean): void {
    visitBagItems((id, link) => visit(id, link === undefined ? undefined : luaString.match(link, "|h%[(.-)%]|h")));
}

export function observeSearchCatalog(events: EventApi, scope: RuntimeScope, refresh: (this: void) => void) {
    for (const event of ["BAG_UPDATE_DELAYED", "TOYS_UPDATED", "SPELLS_CHANGED", "GET_ITEM_INFO_RECEIVED"] as const) {
        const subscribed = events.on(scope, event, refresh);
        if (!subscribed.ok) reportNativeError(subscribed.reason);
    }
}
