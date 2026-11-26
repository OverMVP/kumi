import type { OwnedMap, OwnedRecord } from "./owned-collections";
import { ref, type ReadonlyRef } from "./reactivity";
import { fail, ok, type Failure, type Result } from "./result";

type Token = string | number | boolean;
type Tokens = Record<string, Token>;
type Resolved<T extends Tokens> = {
    readonly [K in keyof T]: T[K] extends string ? string : T[K] extends number ? number : boolean;
};

export interface Theme<T extends Tokens, Name extends string> {
    name: ReadonlyRef<Name | "Default">;
    tokens: ReadonlyRef<Resolved<T>>;
    select: (this: void, name: Name | "Default") => Result<void>;
}

export class ThemeBuilder<T extends Tokens, Name extends string = never> {
    private readonly variants = new Map<string, Resolved<T>>() as OwnedMap<string, Resolved<T>>;
    private readonly defaults: OwnedRecord<T>;
    private failure?: Failure;

    constructor(defaults: T) {
        this.defaults = { ...defaults as OwnedRecord<T> };
    }

    add<Next extends string, Patch extends Partial<Resolved<T>>>(name: Next extends "Default" ? never : Next,
        tokens: Patch & Record<Exclude<keyof Patch, keyof T>, never>): ThemeBuilder<T, Name | Next> {
        if (name === "Default" || this.variants.has(name)) this.failure ??= fail(`Duplicate theme: ${name}`);
        else this.variants.set(name, { ...this.defaults, ...tokens as unknown as OwnedRecord<Patch> } as Resolved<T>);
        return this as ThemeBuilder<T, Name | Next>;
    }

    build(): Result<Theme<T, Name>> {
        if (this.failure) return this.failure;
        const variants = new Map(this.variants);
        const defaults = { ...this.defaults } as Resolved<T>;
        const active = ref<Name | "Default">("Default");
        const tokens = ref(defaults);
        return ok({
            name: active,
            tokens,
            select: name => {
                if (name !== "Default" && !variants.has(name)) return fail(`Unknown theme: ${name}`);
                tokens.value = variants.get(name) ?? defaults;
                active.value = name;
                return ok(undefined);
            },
        });
    }
}
