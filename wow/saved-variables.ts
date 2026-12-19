import { fail, ok, type Result } from "../src/result";
import { ownedMap } from "../src/owned-collections";
import type { StoreStorage } from "@kumi/state";
import { rawField, setRawField } from "./lua-table";
import { api, isSecret, reveal, revealTable } from "./native";

/** A value WoW can write to a SavedVariables file: text, finite numbers, booleans, lists and records of them. */
export type SavedValue = string | number | boolean | readonly SavedValue[] | { readonly [key: string]: SavedValue };
/** A record whose fields are all savable. Interfaces work as well as type literals. */
export type SavedRecord<State> = { readonly [Key in keyof State]: SavedValue };

type PartitionField<State> = {
    [K in keyof State]: State[K] extends readonly unknown[] ? never : string extends keyof State[K] ? K : never
}[keyof State] & string;

export interface SavedVariablesStorage<State extends object> extends StoreStorage<State> {
    /** Atomically replace just the supplied top-level fields. */
    writeFields(this: void, changes: Partial<State>): Result<void>;
    /** Read one detached entry without copying other partitions or creating the store. */
    readEntry<K extends PartitionField<State>>(this: void, field: K, id: string):
        Result<State[K][string & keyof State[K]] | undefined>;
    /** Replace one entry of a string-keyed dictionary. Passing undefined removes it. */
    writeEntry<K extends PartitionField<State>>(this: void, field: K, id: string,
        value: State[K][string & keyof State[K]] | undefined): Result<void>;
}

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
    const table = revealTable(plain);
    if (table === undefined) return;
    // Both lists and sparse dictionaries can contain [1]. Never use # or compact their keys.
    const record: Record<string, SavedValue> = {};
    for (const [key, entry] of table as LuaPairsIterable<{}, unknown>) {
        const name = reveal(key);
        if (typeof name !== "string" && (typeof name !== "number" || !Number.isFinite(name))) continue;
        const copy = copySaved(entry, depth + 1);
        if (copy !== undefined) setRawField(record, name, copy);
    }
    return record;
}

function keyKind(table: object) {
    let numeric = false;
    let named = false;
    for (const [key] of table as LuaPairsIterable<{}, unknown>) {
        if (typeof key === "number") numeric = true;
        else named = true;
        if (numeric && named) return "mixed";
    }
    return numeric ? "numeric" : named ? "named" : "empty";
}

function sameShape(value: unknown, fallback: unknown) {
    if (typeof value !== typeof fallback) return false;
    if (typeof value === "number") return Number.isFinite(value);
    if (typeof value === "object") {
        // SavedVariables use the same Lua representation for an empty list and an empty record.
        // Match their contents once both sides contain enough data to identify the shape.
        const kind = keyKind(fallback as object);
        if (kind === "empty" || kind === "mixed") return true;
        const stored = keyKind(value as object);
        return stored === "empty" || stored === "mixed" || stored === kind;
    }
    return true;
}

/** Open one record of a TOC-declared SavedVariables table for a store. */
export function savedVariablesStorage<State extends SavedRecord<State>>(
    { global, key, defaults, isReady = loggedIn }: SavedVariablesOptions<State>,
): SavedVariablesStorage<State> {
    const keys = Object.keys(defaults) as (keyof State & string)[];
    const claim = global + "." + key;

    function root() {
        if (!isReady()) return fail("SavedVariables " + global + " are not loaded yet. Open the store after the player logs in.");
        const stored = rawField<object>(api, global);
        if (isSecret(stored) || stored !== undefined && revealTable(stored) === undefined) return fail("Invalid SavedVariables table: " + global);
        return ok(stored);
    }

    function openRecord(): Result<object> {
        const opened = root();
        if (!opened.ok) return opened;
        const stored = rawField(opened.value, key);
        if (isSecret(stored)) return fail("Invalid saved record: " + claim);
        if (stored !== undefined) {
            const record = revealTable(stored as object);
            return record === undefined ? fail("Invalid saved record: " + claim) : ok(record);
        }
        const record = {};
        if (opened.value) setRawField(opened.value as object, key, record);
        else setRawField(api, global, { [key]: record });
        return ok(record);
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
            const stored = rawField<object>(opened.value, key);
            if (isSecret(stored)) return fail("Invalid saved record: " + claim);
            if (stored === undefined) return ok(undefined);
            if (revealTable(stored) === undefined) return fail("Invalid saved record: " + claim);
            const result: Partial<State> = {};
            for (const field of keys) {
                const value = copySaved(rawField(stored, field), 0);
                if (value !== undefined && sameShape(value, defaults[field])) result[field] = value as State[typeof field];
            }
            return ok(result);
        },
        readEntry: (field, id) => {
            if (typeof reveal(id) !== "string" || typeof defaults[field] !== "object") return fail("Invalid partition in " + claim);
            const opened = root();
            if (!opened.ok) return opened;
            const record = rawField<object>(opened.value, key);
            if (isSecret(record)) return fail("Invalid saved record: " + claim);
            if (record === undefined) return ok(undefined);
            if (revealTable(record) === undefined) return fail("Invalid saved record: " + claim);
            const raw = rawField<object>(record, field);
            if (isSecret(raw)) return fail("Invalid saved partition in " + claim);
            if (raw === undefined) return ok(undefined);
            if (revealTable(raw) === undefined) return fail("Invalid saved partition in " + claim);
            const entry = rawField(raw, id);
            const value = copySaved(entry, 1);
            if (value === undefined && (isSecret(entry) || entry !== undefined)) return fail("Invalid saved entry in " + claim);
            return ok(value as State[typeof field][string & keyof State[typeof field]] | undefined);
        },
        writeFields: changes => {
            const staged: Record<string, SavedValue> = {};
            for (const [field, entry] of changes as unknown as LuaPairsIterable<keyof State & string, unknown>) {
                const value = copySaved(entry, 0);
                if (typeof field !== "string" || value === undefined || !sameShape(value, defaults[field])) {
                    return fail("Invalid saved field in " + claim);
                }
                staged[field] = value;
            }
            const opened = openRecord();
            if (!opened.ok) return opened;
            for (const [field, value] of staged as unknown as LuaPairsIterable<string, SavedValue>) {
                setRawField(opened.value, field, value);
            }
            return ok(undefined);
        },
        writeEntry: (field, id, entry) => {
            if (typeof reveal(id) !== "string" || typeof defaults[field] !== "object") return fail("Invalid partition in " + claim);
            const value = copySaved(entry, 1);
            if (value === undefined && (isSecret(entry) || entry !== undefined)) return fail("Invalid saved entry in " + claim);
            const opened = openRecord();
            if (!opened.ok) return opened;
            const raw = rawField(opened.value, field);
            if (isSecret(raw)) return fail("Invalid saved partition in " + claim);
            if (raw === undefined) {
                if (value !== undefined) setRawField(opened.value, field, { [id]: value });
            } else {
                const partition = revealTable(raw as object);
                if (partition === undefined) return fail("Invalid saved partition in " + claim);
                setRawField(partition, id, value);
            }
            return ok(undefined);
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
