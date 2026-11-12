declare function rawget(this: void, value: object, key: string | number): unknown;
declare function setmetatable<T extends object>(this: void, value: T, meta: { __mode: "k" }): T;

export function rawField<T = unknown>(value: unknown, key: string | number): T | undefined {
    return typeof value === "object" && value ? rawget(value, key) as T | undefined : undefined;
}

export function weakKeys<T extends object>(table: T): T {
    return setmetatable(table, { __mode: "k" });
}
