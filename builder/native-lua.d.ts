declare type AnyNotNil = {};
declare type LuaMultiReturn<T extends unknown[]> = T & { readonly __tstlMultiReturn: never };

declare const $multi: <T extends unknown[]>(this: void, ...values: T) => LuaMultiReturn<T>;
declare const $vararg: string[];

declare type KumiLuaIterator<T, S> = S extends undefined
    ? (this: void) => T
    : LuaMultiReturn<[(this: void, state: S, key: T extends LuaMultiReturn<infer Slots> ? Slots[0] : T) => T,
        S, T extends LuaMultiReturn<infer Slots> ? Slots[0] : T]>;

declare type LuaIterable<T, S = undefined> = Iterable<T> & KumiLuaIterator<T, S> & {
    readonly __kumiLuaIteration: "iterator";
};

declare type LuaPairsIterable<K extends {}, V> = Iterable<[K, V]> & { readonly __kumiLuaIteration: "pairs" };
declare type LuaPairsKeyIterable<K extends {}> = Iterable<K> & { readonly __kumiLuaIteration: "keys" };

declare interface LuaTable<K extends {} = {}, V = any> extends LuaPairsIterable<K, V> {
    length(this: LuaTable<K, V>): number;
    get(this: LuaTable<K, V>, key: K): V;
    set(this: LuaTable<K, V>, key: K, value: V): void;
    has(this: LuaTable<K, V>, key: K): boolean;
    delete(this: LuaTable<K, V>, key: K): boolean;
    isEmpty(this: LuaTable<K, V>): boolean;
}

declare interface ReadonlyLuaMap<K extends {} = {}, V = any> extends LuaPairsIterable<K, V> {
    get(this: ReadonlyLuaMap<K, V>, key: K): V | undefined;
    has(this: ReadonlyLuaMap<K, V>, key: K): boolean;
    isEmpty(this: ReadonlyLuaMap<K, V>): boolean;
}

declare interface LuaMap<K extends {} = {}, V = any> extends ReadonlyLuaMap<K, V> {
    set(this: LuaMap<K, V>, key: K, value: V): void;
    delete(this: LuaMap<K, V>, key: K): boolean;
}

declare interface ReadonlyLuaSet<K extends {} = {}> extends LuaPairsKeyIterable<K> {
    has(this: ReadonlyLuaSet<K>, key: K): boolean;
    isEmpty(this: ReadonlyLuaSet<K>): boolean;
}

declare interface LuaSet<K extends {} = {}> extends ReadonlyLuaSet<K> {
    add(this: LuaSet<K>, key: K): void;
    delete(this: LuaSet<K>, key: K): boolean;
}

declare const LuaTable: new <K extends {} = {}, V = any>() => LuaTable<K, V>;
declare const LuaMap: new <K extends {} = {}, V = any>() => LuaMap<K, V>;
declare const LuaSet: new <K extends {} = {}>() => LuaSet<K>;

declare interface ObjectConstructor {
    keys<K extends {}, V>(value: LuaPairsIterable<K, V> | LuaPairsKeyIterable<K>): K[];
    values<K extends {}, V>(value: LuaPairsIterable<K, V>): V[];
    entries<K extends {}, V>(value: LuaPairsIterable<K, V>): [K, V][];
}
