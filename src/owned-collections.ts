declare const collectionOwner: unique symbol;

/** Internal collection types created by the SDK. */
export interface OwnedMap<Key, Value> extends Map<Key, Value> {
    readonly [collectionOwner]: "map";
}

export interface OwnedReadonlyMap<Key, Value> extends ReadonlyMap<Key, Value> {
    readonly [collectionOwner]: "map";
}

export interface OwnedWeakMap<Key extends object, Value> extends WeakMap<Key, Value> {
    readonly [collectionOwner]: "weakmap";
}

export interface OwnedSet<Value> extends Set<Value> {
    readonly [collectionOwner]: "set";
}

export interface OwnedArray<Value> extends Array<Value> {
    readonly [collectionOwner]: "array";
}

/** Use at SDK boundaries that already require a dense sequence. */
export interface OwnedReadonlyArray<Value> extends ReadonlyArray<Value> {
    readonly [collectionOwner]: "array";
}

/** A Lua array whose numbered slots may be absent. */
export interface OwnedLuaArray<Value> extends Array<Value> {
    readonly [collectionOwner]: "lua-array";
}

/** A plain record created and managed by the SDK. */
export type OwnedRecord<Value extends object> = Value & { readonly [collectionOwner]: "record" };

export function ownedMap<Key, Value>(): OwnedMap<Key, Value> {
    return new Map<Key, Value>() as OwnedMap<Key, Value>;
}

export function ownedWeakMap<Key extends object, Value>(): OwnedWeakMap<Key, Value> {
    return new WeakMap<Key, Value>() as OwnedWeakMap<Key, Value>;
}

export function ownedSet<Value>(): OwnedSet<Value> {
    return new Set<Value>() as OwnedSet<Value>;
}

export function ownedArray<Value>(defaultValue: Value[] = []): OwnedArray<Value> {
    const values: Value[] = defaultValue;
    return values as OwnedArray<Value>;
}
