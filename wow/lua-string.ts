import type { LuaMultiReturn } from "@kumi/wow-generated";

declare const string: {
    char(this: void, ...bytes: number[]): string;
    format(this: void, template: string, ...values: (string | number)[]): string;
    find(this: void, value: string, pattern: string, start?: number, plain?: boolean):
        LuaMultiReturn<[first?: number, last?: number]>;
    match(this: void, value: string, pattern: string, start?: number): string | undefined;
    gsub(this: void, value: string, pattern: string, replace: (this: void, match: string) => string):
        LuaMultiReturn<[text: string, replacements: number]>;
    sub(this: void, value: string, first: number, last?: number): string;
};

export const luaString = string;
