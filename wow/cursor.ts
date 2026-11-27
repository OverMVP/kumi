import { api, reveal, type LuaMultiReturn } from "./native";

declare const $multi: (<const Values extends unknown[]>(this: void, ...values: Values) => LuaMultiReturn<Values>) & {
    readonly __tstlExtension: "MultiFunction";
};

/** Read the cursor's first result when the client exposes it. */
export function readCursorKind(this: void): string | undefined {
    const read = api.GetCursorInfo;
    if (read === undefined) return undefined;
    return reveal(read()[0]);
}

/** A spell, bag item, or collected toy carried by the WoW cursor. */
export type CursorAction = { readonly kind: "spell" | "item" | "toy"; readonly id: number };

function readCursorActionParts(this: void): LuaMultiReturn<[] | [kind: CursorAction["kind"], id: number]> {
    const read = api.GetCursorInfo;
    if (read === undefined) return $multi();
    // WoW returns the spellbook index first and the spell ID last.
    const [rawKind, first, , spell] = read();
    const kind = reveal(rawKind);
    if (kind !== "spell" && kind !== "item" && kind !== "toy") return $multi();
    let rawId = first;
    if (kind === "spell") rawId = spell;
    const id = reveal(rawId);
    if (typeof id !== "number" || !(id > 0 && id <= 2147483647 && Math.floor(id) === id)) return $multi();
    return $multi(kind, id);
}

/** Check whether the cursor carries an assignable action without resolving toy ownership. */
export function hasCursorAction(this: void): boolean {
    return readCursorActionParts()[0] !== undefined;
}

/** Read an action suitable for assignment to a secure action slot. */
export function readCursorAction(this: void): CursorAction | undefined {
    const [kind, id] = readCursorActionParts();
    if (kind === undefined) return undefined;
    if (kind === "item") {
        const ownsToy = api.PlayerHasToy;
        if (ownsToy !== undefined && reveal(ownsToy(id)) === true) return { kind: "toy", id };
    }
    return { kind, id };
}
