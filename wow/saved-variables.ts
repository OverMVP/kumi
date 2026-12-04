import { fail, ok, type Result } from "../src/result";
import { ownedMap, type OwnedLuaArray } from "../src/owned-collections";
import type { StoreStorage } from "@kumi/state";
import { rawField, setRawField } from "./lua-table";
import { api, reveal } from "./native";

/** A value WoW can write to a SavedVariables file: text, finite numbers, booleans, lists and records of them. */
export type SavedValue = string | number | boolean | readonly SavedValue[] | { readonly [key: string]: SavedValue };
/** A record whose fields are all savable. Interfaces work as well as type literals. */
export type SavedRecord<State> = { readonly [Key in keyof State]: SavedValue };

export interface SavedVariablesOptions<State extends SavedRecord<State>> {
    /** The global named in the TOC's `## SavedVariables` or `## SavedVariablesPerCharacter` line. */
    global: string;
    /** The record inside that global. Use one key per store. */
    key: string;
    /** Field names and their types. Saved fields with another type fall back to these values. */
    defaults: State;
    /** Defaults to "the player is logged in", when WoW has loaded every SavedVariables file of enabled addons. */
    isReady?(this: void): boolean;
}

const claims = ownedMap<string, string>();
const MAX_DEPTH = 16;

function loggedIn() {
    return reveal(api.IsLoggedIn?.()) === true;
}

// Copy only what WoW can serialize and drop protected values, so a reactive list never aliases the saved table.
function copySaved(value: unknown, depth: number): SavedValue | undefined {
    const plain = reveal(value);
    if (typeof plain === "string" || typeof plain === "boolean") return plain;
    if (typeof plain === "number") return Number.isFinite(plain) ? plain : undefined;
    if (typeof plain !== "object" || plain === null || depth > MAX_DEPTH) return undefined;
    if (Array.isArray(plain)) {
        const items = plain as OwnedLuaArray<unknown>;
        const list: SavedValue[] = [];
        for (let index = 0; index < items.length; index++) {
            const copy = copySaved(items[index], depth + 1);
            if (copy !== undefined) list.push(copy);
        }
        return list;
    }
    const source = plain as Record<string, unknown>;
    const record: Record<string, SavedValue> = {};
    for (const name of Object.keys(source)) {
        const copy = copySaved(source[name], depth + 1);
        if (copy !== undefined) record[name] = copy;
    }
    return record;
}

function sameShape(value: unknown, fallback: unknown) {
    if (typeof value !== typeof fallback) return false;
    if (typeof value === "number") return Number.isFinite(value);
    if (typeof value === "object") {
        // SavedVariables use the same Lua representation for an empty list and an empty record.
        // Match their contents once both sides contain enough data to identify the shape.
        if (Array.isArray(value) === Array.isArray(fallback)) return true;
        return Object.keys(value as Record<string, unknown>).length === 0 ||
            Object.keys(fallback as Record<string, unknown>).length === 0;
    }
    return true;
}

/** Open one record of a TOC-declared SavedVariables table for a store. */
export function savedVariablesStorage<State extends SavedRecord<State>>(
    { global, key, defaults, isReady = loggedIn }: SavedVariablesOptions<State>,
): StoreStorage<State> {
    const keys = Object.keys(defaults) as (keyof State & string)[];
    const claim = global + "." + key;

    function root() {
        if (!isReady()) return fail("SavedVariables " + global + " are not loaded yet. Open the store after the player logs in.");
        const stored = reveal(rawField(api, global));
        if (stored !== undefined && typeof stored !== "object") return fail("Invalid SavedVariables table: " + global);
        return ok(stored);
    }

    return {
        claim: owner => {
            const holder = claims.get(claim);
            if (holder !== undefined) return fail("SavedVariables " + claim + " is already used by store " + holder);
            claims.set(claim, owner);
            return ok(() => { if (claims.get(claim) === owner) claims.delete(claim); });
        },
        read: () => {
            const opened = root();
            if (!opened.ok) return opened;
            const stored = reveal(rawField(opened.value, key));
            if (stored === undefined) return ok(undefined);
            if (typeof stored !== "object") return fail("Invalid saved record: " + claim);
            const result: Partial<State> = {};
            for (const field of keys) {
                const value = copySaved(rawField(stored, field), 0);
                if (value !== undefined && sameShape(value, defaults[field])) result[field] = value as State[typeof field];
            }
            return ok(result);
        },
        write: snapshot => {
            const opened = root();
            if (!opened.ok) return opened;
            const record: Record<string, unknown> = {};
            for (const field of keys) {
                const value = copySaved(snapshot[field], 0);
                if (value === undefined || !sameShape(value, defaults[field])) return fail("Invalid saved value: " + claim + "." + field);
                record[field] = value;
            }
            if (opened.value) setRawField(opened.value as object, key, record);
            else setRawField(api, global, { [key]: record });
            return ok(undefined);
        },
    };
}
