import { fail, ok } from "../src/result";
import type { StoreStorage } from "@kumi/state";
import { rawField, setRawField } from "./lua-table";
import { api, reveal } from "./native";

type SavedValue = string | number | boolean;

export interface SavedVariablesOptions<State extends Record<string, SavedValue>> {
    global: string;
    key: string;
    defaults: State;
    isReady(this: void): boolean;
}

/** Opens one record in a .toc-declared SavedVariables table once the host has loaded it. */
export function savedVariablesStorage<State extends Record<string, SavedValue>>(
    { global, key, defaults, isReady }: SavedVariablesOptions<State>,
): StoreStorage<State> {
    const keys = Object.keys(defaults) as (keyof State & string)[];

    function root() {
        if (!isReady()) return fail("SavedVariables are not ready: " + global);
        const stored = reveal(rawField(api, global));
        if (stored !== undefined && typeof stored !== "object") return fail("Invalid SavedVariables table: " + global);
        return ok(stored);
    }

    function valid<K extends keyof State & string>(field: K, value: unknown): value is State[K] {
        return typeof value === typeof defaults[field] && (typeof value !== "number" || Number.isFinite(value));
    }

    return {
        read: () => {
            const opened = root();
            if (!opened.ok) return opened;
            const stored = reveal(rawField(opened.value, key));
            if (stored === undefined) return ok(undefined);
            if (typeof stored !== "object") return fail("Invalid saved store: " + key);
            const result: Partial<State> = {};
            for (const field of keys) {
                const value = reveal(rawField(stored, field));
                if (valid(field, value)) result[field] = value;
            }
            return ok(result);
        },
        write: snapshot => {
            const opened = root();
            if (!opened.ok) return opened;
            const record: Partial<State> = {};
            for (const field of keys) {
                const value = reveal(snapshot[field]);
                if (!valid(field, value)) return fail("Invalid saved value: " + key + "." + field);
                record[field] = value;
            }
            if (opened.value) setRawField(opened.value as object, key, record);
            else setRawField(api, global, { [key]: record });
            return ok(undefined);
        },
    };
}
