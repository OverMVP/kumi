type LuaKey = string | number | object;

/** Visit a plain Lua record in unspecified order, without a key array. Do not insert keys during traversal. */
export function forEachRecordEntry<Key extends string | number, Value>(this: void, record: Readonly<Record<Key, Value>>,
    visit: (this: void, key: Key, value: Value) => void): void {
    for (const [key, value] of record as unknown as LuaPairsIterable<Key, Value>) visit(key, value);
}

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
