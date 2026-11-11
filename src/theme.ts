import { ref, type ReadonlyRef } from "./reactivity";

type Token = string | number | boolean;
type Tokens = Record<string, Token>;
type Resolved<T extends Tokens> = {
    readonly [K in keyof T]: T[K] extends string ? string : T[K] extends number ? number : boolean;
};

export interface Theme<T extends Tokens, Name extends string> {
    name: ReadonlyRef<Name | "Default">;
    tokens: ReadonlyRef<Resolved<T>>;
    select: (this: void, name: Name | "Default") => void;
}

export class ThemeBuilder<T extends Tokens, Name extends string = never> {
    private readonly variants = new Map<string, Resolved<T>>();
    private readonly defaults: T;

    constructor(defaults: T) {
        this.defaults = { ...defaults };
    }

    add<Next extends string, Patch extends Partial<Resolved<T>>>(name: Next extends "Default" ? never : Next,
        tokens: Patch & Record<Exclude<keyof Patch, keyof T>, never>): ThemeBuilder<T, Name | Next> {
        if (name === "Default" || this.variants.has(name)) throw new Error(`Duplicate theme: ${name}`);
        this.variants.set(name, { ...this.defaults, ...tokens } as Resolved<T>);
        return this as ThemeBuilder<T, Name | Next>;
    }

    build(): Theme<T, Name> {
        const variants = new Map(this.variants);
        const defaults = { ...this.defaults } as Resolved<T>;
        const active = ref<Name | "Default">("Default");
        const tokens = ref(defaults);
        return {
            name: active,
            tokens,
            select: name => {
                if (name !== "Default" && !variants.has(name)) throw new Error(`Unknown theme: ${name}`);
                tokens.value = variants.get(name) ?? defaults;
                active.value = name;
            },
        };
    }
}
