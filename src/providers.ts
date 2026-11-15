import { fail, ok, type Result } from "./result";

export interface ServiceToken<Value extends object> {
    readonly name: string;
    readonly valueType?: Value;
}

type Tokens = readonly ServiceToken<object>[];
type ValueOf<Token> = Token extends new (...dependencies: never[]) => infer Instance ? Instance
    : Token extends ServiceToken<infer Value> ? Value : never;
type Values<Dependencies extends Tokens> = {
    [Key in keyof Dependencies]: ValueOf<Dependencies[Key]>;
};

type Factory = (this: void, ...dependencies: never[]) => object;
type ServiceClass<Value extends object = object> = new (...dependencies: never[]) => Value;
type ClassProvider<Value extends object = object> = ServiceClass<Value> & Pick<ServiceToken<Value>, "name"> & { readonly prototype: object };

type ConfiguredProvider = { readonly provide: ServiceToken<object> } & (
    | { readonly useValue: object; readonly inject?: never; readonly useFactory?: never; readonly useClass?: never }
    | { readonly inject: Tokens; readonly useFactory: Factory; readonly useValue?: never; readonly useClass?: never }
    | { readonly inject: Tokens; readonly useClass: ServiceClass; readonly useValue?: never; readonly useFactory?: never }
);

export type ProviderDeclaration = ConfiguredProvider | ClassProvider;

type CheckedProvider<Provider> = Provider extends ClassProvider
    ? new () => object
    : Provider extends { useValue: object; provide: infer Token }
        ? { useValue: ValueOf<Token> }
        : Provider extends { provide: infer Token; inject: infer Dependencies extends Tokens }
            ? Provider extends { useClass: ServiceClass }
                ? { useClass: new (...dependencies: Values<Dependencies>) => ValueOf<Token> }
                : { useFactory(this: void, ...dependencies: Values<Dependencies>): ValueOf<Token> }
            : never;

export type CheckedProviders<Providers extends readonly ProviderDeclaration[]> = {
    [Key in keyof Providers]: Providers[Key] & CheckedProvider<Providers[Key]>;
};

export function createServiceProvider(declaration: ProviderDeclaration): ServiceProvider {
    if ("prototype" in declaration) return { token: declaration, dependencies: [], create: () => new declaration() };
    const token = declaration.provide;
    if (declaration.useValue !== undefined) return provide(token, { useValue: declaration.useValue });
    const dependencies = declaration.inject;
    const factory = declaration.useFactory;
    if (factory) return { token, dependencies, create: values => factory(...values as readonly never[]) };
    const Service = declaration.useClass;
    return { token, dependencies, create: values => new Service(...values as readonly never[]) };
}

export type ServiceExports = Readonly<Record<string, ServiceToken<object>>>;
export type PublicServices<Exports extends ServiceExports> = {
    readonly [Key in keyof Exports]: ValueOf<Exports[Key]>;
};

export interface ServiceProvider {
    readonly token: ServiceToken<object>;
    readonly dependencies: Tokens;
    create(this: void, dependencies: readonly object[]): object;
}

export function serviceToken<Value extends object>(name: string): ServiceToken<Value> {
    return { name };
}

export function provide<Value extends object, const Dependencies extends Tokens>(token: ServiceToken<Value> | ClassProvider<Value>, options: {
    readonly inject: Dependencies;
    useFactory(this: void, ...dependencies: Values<Dependencies>): NoInfer<Value>;
}): ServiceProvider;
export function provide<Value extends object>(token: ServiceToken<Value> | ClassProvider<Value>,
    options: { readonly useValue: NoInfer<Value> }): ServiceProvider;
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
    providers: readonly ServiceProvider[], publicTokens: Exports,
    imported: ReadonlyMap<ServiceToken<object>, object> = new Map(),
    resolveInput?: (this: void, token: ServiceToken<object>) => Result<object> | undefined): Result<PublicServices<Exports>> {
    const definitions = new Map<ServiceToken<object>, ServiceProvider>();
    const values = new Map(imported);
    const path: ServiceToken<object>[] = [];

    for (const provider of providers) {
        if (definitions.has(provider.token) || values.has(provider.token)) {
            return fail(`Module ${moduleId}: duplicate provider ${provider.token.name}`);
        }
        definitions.set(provider.token, provider);
    }

    function resolve(token: ServiceToken<object>): Result<object> {
        const value = values.get(token);
        if (value !== undefined) return ok(value);
        const provider = definitions.get(token);
        if (!provider) return resolveInput?.(token) ?? fail(`Module ${moduleId}: missing provider ${token.name}`);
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
        if (!definitions.has(token) && !imported.has(token)) {
            return fail(`Module ${moduleId}: cannot export unregistered provider ${token.name}`);
        }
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
