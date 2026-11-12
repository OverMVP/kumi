import { fail, type Result } from "./result";

export type CVarValue = string | number | boolean;
export interface CVarCodec<Value extends CVarValue> {
    decode(this: void, value: string): Value | undefined;
    encode(this: void, value: unknown): string | undefined;
}

export type CVarSchema = Readonly<Record<string, CVarCodec<CVarValue>>>;
export type CVarName<Schema extends CVarSchema> = keyof Schema & string;
export type CVarValueFor<Schema extends CVarSchema, Name extends CVarName<Schema>> =
    Exclude<ReturnType<Schema[Name]["decode"]>, undefined>;

export interface RawCVars {
    read(this: void, name: string): string | undefined;
    readDefault(this: void, name: string): string | undefined;
    write(this: void, name: string, value: string): Result<void>;
    register?(this: void, name: string, defaultValue: string): Result<void>;
}

export interface CVars<Schema extends CVarSchema> {
    readonly raw: RawCVars;
    read<Name extends CVarName<Schema>>(this: void, name: Name): CVarValueFor<Schema, Name> | undefined;
    readDefault<Name extends CVarName<Schema>>(this: void, name: Name): CVarValueFor<Schema, Name> | undefined;
    write<Name extends CVarName<Schema>>(this: void, name: Name, value: NoInfer<CVarValueFor<Schema, Name>>): Result<void>;
    register<Name extends CVarName<Schema>>(this: void, name: Name, value: NoInfer<CVarValueFor<Schema, Name>>): Result<void>;
}

function numeric(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function parseNumber(value: string) {
    if (value.trim() === "") return undefined;
    const number = Number(value);
    return numeric(number) ? number : undefined;
}

const boolean: CVarCodec<boolean> = {
    decode: value => value === "1" ? true : value === "0" ? false : undefined,
    encode: value => typeof value === "boolean" ? (value ? "1" : "0") : undefined,
};
const string: CVarCodec<string> = { decode: value => value, encode: value => typeof value === "string" ? value : undefined };
const number: CVarCodec<number> = { decode: parseNumber, encode: value => numeric(value) ? String(value) : undefined };

function integer(min = -Infinity, max = Infinity): CVarCodec<number> {
    const valid = (value: unknown): value is number => numeric(value) && Math.floor(value) === value && value >= min && value <= max;
    return {
        decode(value) { const parsed = parseNumber(value); return valid(parsed) ? parsed : undefined; },
        encode: value => valid(value) ? String(value) : undefined,
    };
}

function oneOf<const Values extends readonly [string, ...string[]] | readonly [number, ...number[]]>(
    ...values: Values
): CVarCodec<Values[number]> {
    const numericChoices = typeof values[0] === "number";
    return {
        decode(value) {
            const candidate = numericChoices ? parseNumber(value) : value;
            for (const choice of values) if (choice === candidate) return choice;
        },
        encode(value) {
            for (const choice of values) if (choice === value) return String(choice);
        },
    };
}

export const cvar = { boolean, string, number, integer, oneOf };

export function defineCVars<const Schema extends CVarSchema>(schema: Schema): Schema { return schema; }

export function createCVars<Schema extends CVarSchema>(schema: Schema, raw: RawCVars): CVars<Schema> {
    function decode<Name extends CVarName<Schema>>(name: Name, value: string | undefined) {
        return value === undefined ? undefined : schema[name]?.decode(value) as CVarValueFor<Schema, Name> | undefined;
    }
    return {
        raw,
        read: name => decode(name, raw.read(name)),
        readDefault: name => decode(name, raw.readDefault(name)),
        write(name, value) {
            const encoded = schema[name]?.encode(value);
            return encoded === undefined ? fail("Invalid CVar value for " + name) : raw.write(name, encoded);
        },
        register(name, value) {
            const encoded = schema[name]?.encode(value);
            if (encoded === undefined) return fail("Invalid CVar default for " + name);
            return raw.register?.(name, encoded) ?? fail("The host does not support CVar registration");
        },
    };
}
