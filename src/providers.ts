import { fail, ok, type Result } from "./result";

export interface ServiceToken<Value extends object> {
    readonly name: string;
    readonly valueType?: Value;
}

type Tokens = readonly ServiceToken<object>[];
type Values<Dependencies extends Tokens> = {
    [Key in keyof Dependencies]: Dependencies[Key] extends ServiceToken<infer Value> ? Value : never;
};

export type ServiceExports = Readonly<Record<string, ServiceToken<object>>>;
export type PublicServices<Exports extends ServiceExports> = {
    readonly [Key in keyof Exports]: Exports[Key] extends ServiceToken<infer Value> ? Value : never;
};

export interface ServiceProvider {
    readonly token: ServiceToken<object>;
    readonly dependencies: Tokens;
    create(this: void, dependencies: readonly object[]): object;
}

export function serviceToken<Value extends object>(name: string): ServiceToken<Value> {
    return { name };
}

export function provide<Value extends object, const Dependencies extends Tokens>(token: ServiceToken<Value>, options: {
    readonly inject: Dependencies;
    useFactory(this: void, ...dependencies: Values<Dependencies>): NoInfer<Value>;
}): ServiceProvider;
export function provide<Value extends object>(token: ServiceToken<Value>, options: { readonly useValue: NoInfer<Value> }): ServiceProvider;
export function provide(token: ServiceToken<object>, options: {
    readonly inject: Tokens;
    useFactory(this: void, ...dependencies: never[]): object;
} | { readonly useValue: object }): ServiceProvider {
    if ("useValue" in options) return { token, dependencies: [], create: () => options.useValue };
    return {
        token,
        dependencies: options.inject,
        create: values => options.useFactory(...values as never[]),
    };
}

export function resolveProviders<Exports extends ServiceExports>(moduleId: string,
    providers: readonly ServiceProvider[], publicTokens: Exports): Result<PublicServices<Exports>> {
    const definitions = new Map<ServiceToken<object>, ServiceProvider>();
    const values = new Map<ServiceToken<object>, object>();
    const path: ServiceToken<object>[] = [];

    for (const provider of providers) {
        if (definitions.has(provider.token)) return fail(`Module ${moduleId}: duplicate provider ${provider.token.name}`);
        definitions.set(provider.token, provider);
    }

    function resolve(token: ServiceToken<object>): Result<object> {
        const value = values.get(token);
        if (value !== undefined) return ok(value);
        const provider = definitions.get(token);
        if (!provider) return fail(`Module ${moduleId}: missing provider ${token.name}`);
        const cycle = path.indexOf(token);
        if (cycle >= 0) {
            const chain = [...path.slice(cycle), token].map(item => item.name).join(" -> ");
            return fail(`Module ${moduleId}: circular provider dependency ${chain}`);
        }

        path.push(token);
        const dependencies: object[] = [];
        for (const dependency of provider.dependencies) {
            const result = resolve(dependency);
            if (!result.ok) {
                path.pop();
                return result;
            }
            dependencies.push(result.value);
        }
        const instance = provider.create(dependencies);
        path.pop();
        values.set(token, instance);
        return ok(instance);
    }

    for (const token of Object.values(publicTokens)) {
        if (!definitions.has(token)) return fail(`Module ${moduleId}: cannot export unregistered provider ${token.name}`);
    }
    for (const provider of providers) {
        const result = resolve(provider.token);
        if (!result.ok) return result;
    }
    const exports: Record<string, object> = {};
    for (const [name, token] of Object.entries(publicTokens)) {
        const result = resolve(token);
        if (!result.ok) return result;
        exports[name] = result.value;
    }
    return ok(exports as PublicServices<Exports>);
}
