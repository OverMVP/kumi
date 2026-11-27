import { actionAvailable, actionIcon, actionName } from "../api/actions";
import { readItemId, readSpellId, visitBagNames, visitCollectedToys, visitPlayerSpells } from "../api/search";
import { actionId, parseActionId, type Action, type ActionKind } from "../domain/actions";

export interface SearchResult extends Action {
    readonly name: string;
    readonly icon: number;
}

const MAX_SEARCH_RESULTS = 4;

/** Match the selected catalog while the action editor is searching. */
export function searchActions(kind: ActionKind, query: string): SearchResult[] {
    const text = query.trim();
    const matches: SearchResult[] = [];
    if (text === "") return matches;

    const exactId = parseActionId(text);
    if (exactId !== undefined) {
        const action = { kind, id: exactId };
        if (actionAvailable(action)) {
            const name = actionName(kind, exactId) ?? kind + " #" + String(exactId);
            matches.push({ kind, id: exactId, name, icon: actionIcon(action) });
        }
        return matches;
    }

    const needle = text.toLowerCase();
    const seen = new Set<number>();
    function visit(id: number, label?: string) {
        if (matches.length >= MAX_SEARCH_RESULTS) return false;
        if (!seen.has(id)) {
            const name = label ?? actionName(kind, id);
            if (name !== undefined && name.toLowerCase().includes(needle)) {
                seen.add(id);
                matches.push({ kind, id, name, icon: actionIcon({ kind, id }) });
            }
        }
        return matches.length < MAX_SEARCH_RESULTS;
    }

    if (kind === "item") {
        visitBagNames(visit);
        if (matches.length === 0) {
            const id = readItemId(text);
            if (id !== undefined && actionAvailable({ kind, id })) visit(id, actionName(kind, id) ?? text);
        }
        return matches;
    }

    if (kind === "toy") {
        visitCollectedToys(visit);
        // An exact name or ID still works when Blizzard's Toy Box filters hide it.
        const id = readItemId(text);
        if (id !== undefined && actionAvailable({ kind, id })) visit(id);
        return matches;
    }

    const exactSpell = readSpellId(text);
    if (actionId(exactSpell) && actionAvailable({ kind, id: exactSpell })) visit(exactSpell);
    if (matches.length < MAX_SEARCH_RESULTS) visitPlayerSpells(visit);
    return matches;
}
