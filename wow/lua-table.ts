type LuaKey = string | number | object;

declare function rawget(this: void, value: object, key: LuaKey): unknown;
declare function rawset(this: void, value: object, key: LuaKey, entry: unknown): void;
declare function setmetatable<T extends object>(this: void, value: T, meta: { __mode: "k" }): T;

export function rawField<T = unknown>(value: unknown, key: LuaKey): T | undefined {
    return typeof value === "object" && value ? rawget(value, key) as T | undefined : undefined;
}

/** Writes a Lua table field without invoking its metatable. Pass undefined to clear the key. */
export function setRawField(table: object, key: LuaKey, value: unknown): void {
    rawset(table, key, value);
}

export function weakKeys<T extends object>(table: T): T {
    return setmetatable(table, { __mode: "k" });
}
