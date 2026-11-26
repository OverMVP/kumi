import { createCVars, fail, ok, type CVarSchema, type CVars, type RawCVars } from "../src";
import type { OwnedArray } from "../src/owned-collections";
import { wowCVarSchema } from "./cvar-schema";
import { rawField } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { protect } from "./protect";

export interface WoWCVarInfo {
    value: string;
    default?: string;
    account?: boolean;
    character?: boolean;
    locked?: boolean;
    secure?: boolean;
    readOnly?: boolean;
}

export interface WoWCVarEntry { name: string; help: string }

export interface WoWRawCVars extends RawCVars {
    readInfo(this: void, name: string): WoWCVarInfo | undefined;
    list(this: void): WoWCVarEntry[];
}

type Reader = (this: void, name: string) => string | undefined;
type Writer = (this: void, name: string, value: string) => boolean | undefined;
type Register = (this: void, name: string, value: string) => void;

function readValue(name: string, reader?: Reader) {
    if (isSecret(name) || reader === undefined) return undefined;
    const result = protect(() => reveal(reader(name)));
    return result.ok ? result.value : undefined;
}

export const rawCVars: WoWRawCVars = {
    read: name => readValue(name, api.C_CVar?.GetCVar ?? rawField<Reader>(api, "GetCVar")),
    readDefault: name => readValue(name, api.C_CVar?.GetCVarDefault ?? rawField<Reader>(api, "GetCVarDefault")),
    write(name, value) {
        if (isSecret(name) || isSecret(value)) return fail("CVar names and values must be readable");
        const modern = api.C_CVar?.SetCVar;
        const write = modern ?? rawField<Writer>(api, "SetCVar");
        if (write === undefined) return fail("CVar writes are unavailable");
        const result = protect(() => reveal(write(name, value)));
        if (!result.ok) return result;
        if (result.value === true || modern === undefined && result.value === undefined) return ok(undefined);
        return fail("The client rejected CVar " + name);
    },
    register(name, defaultValue) {
        if (isSecret(name) || isSecret(defaultValue)) return fail("CVar names and values must be readable");
        const register = api.C_CVar?.RegisterCVar ?? rawField<Register>(api, "RegisterCVar");
        if (register === undefined) return fail("CVar registration is unavailable");
        return protect(() => register(name, defaultValue));
    },
    readInfo(name) {
        if (isSecret(name)) return undefined;
        const read = api.C_CVar?.GetCVarInfo;
        if (read === undefined) {
            const value = rawCVars.read(name);
            return value === undefined ? undefined : { value, default: rawCVars.readDefault(name) };
        }
        const result = protect(() => {
            const [value, initial, account, character, locked, secure, readOnly] = read(name);
            const plain = reveal(value);
            if (plain === undefined) return undefined;
            return { value: plain, default: reveal(initial), account: reveal(account), character: reveal(character),
                locked: reveal(locked), secure: reveal(secure), readOnly: reveal(readOnly) };
        });
        return result.ok ? result.value : undefined;
    },
    list() {
        type ConsoleCommands = typeof api.ConsoleGetAllCommands;
        const read = rawField<{ GetAllCommands?: ConsoleCommands }>(api, "C_Console")?.GetAllCommands ?? api.ConsoleGetAllCommands;
        if (read === undefined) return [];
        const result = protect(read);
        if (!result.ok || typeof result.value !== "object") return [];
        const type = api.Enum?.ConsoleCommandType?.Cvar ?? 0;
        const entries: WoWCVarEntry[] = [];
        for (const entry of result.value as OwnedArray<NonNullable<ReturnType<ConsoleCommands>>[number]>) {
            const name = reveal(entry.command);
            if (name === undefined || reveal(entry.commandType) !== type) continue;
            entries.push({ name, help: reveal(entry.help) ?? "" });
        }
        return entries;
    },
};

export function createWoWCVars<Schema extends CVarSchema>(schema: Schema): CVars<Schema> {
    const typed = createCVars(schema, rawCVars);
    return {
        raw: rawCVars,
        read: name => isSecret(name) ? undefined : typed.read(name),
        readDefault: name => isSecret(name) ? undefined : typed.readDefault(name),
        write: (name, value) => isSecret(name) || isSecret(value) ? fail("CVar names and values must be readable") : typed.write(name, value),
        register: (name, value) => isSecret(name) || isSecret(value) ? fail("CVar names and values must be readable") : typed.register(name, value),
    };
}

export const cvars = createWoWCVars(wowCVarSchema);
