import type { LuaMultiReturn } from "@kumi/wow-generated";

type MatchIterator<Value> = Iterable<Value> & { readonly __tstlIterable: "Iterable" };

declare const string: {
    char(this: void, ...bytes: number[]): string;
    format(this: void, template: string, ...values: (string | number)[]): string;
    find(this: void, value: string, pattern: string, start?: number, plain?: boolean):
        LuaMultiReturn<[first?: number, last?: number]>;
    match(this: void, value: string, pattern: string, start?: number): string | undefined;
    gmatch(this: void, value: string, pattern: string): MatchIterator<string>;
    gmatch<Captures extends unknown[]>(this: void, value: string, pattern: string): MatchIterator<LuaMultiReturn<Captures>>;
    gsub(this: void, value: string, pattern: string, replace: string | ((this: void, match: string) => string), max?: number):
        LuaMultiReturn<[text: string, replacements: number]>;
    sub(this: void, value: string, first: number, last?: number): string;
};

export const luaString = string;
