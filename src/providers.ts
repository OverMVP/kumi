import { fail, ok, type Result } from "./result";
import type { RuntimeScope } from "./runtime";
import type { FeatureLifecycle } from "./feature-scope";
import { ownedArray, type OwnedArray, type OwnedMap, type OwnedReadonlyArray } from "./owned-collections";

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

export type ResolveProviderInput = <Value extends object>(this: void, token: ServiceToken<Value>) => Result<Value>;

interface ClassLifecycle<Value extends object> {
    initialize?(this: void, instance: Value): Result<void> | void;
    destroy?(this: void, instance: Value): void;
    enable?(this: void, instance: Value, scope: RuntimeScope): Result<void> | void;
    disable?(this: void, instance: Value): void;
    subscribe?(this: void, instance: Value, scope: RuntimeScope, ready: (this: void) => boolean,
        input: ResolveProviderInput): Result<void> | void;
}

type ConfiguredProvider = { readonly provide: ServiceToken<object> } & (
    | { readonly useValue: object; readonly inject?: never; readonly useFactory?: never; readonly useClass?: never; readonly lifecycle?: never }
    | { readonly inject: Tokens; readonly useFactory: Factory; readonly useValue?: never; readonly useClass?: never; readonly lifecycle?: never }
    | { readonly inject: Tokens; readonly useClass: ServiceClass; readonly useValue?: never; readonly useFactory?: never;
        readonly lifecycle?: ClassLifecycle<never> }
);

export type ProviderDeclaration = ConfiguredProvider | ClassProvider;

type CheckedProvider<Provider, InferConstructor extends boolean> = Provider extends ClassProvider
    ? InferConstructor extends true ? Provider : new () => object
    : Provider extends { useValue: object; provide: infer Token }
        ? { useValue: ValueOf<Token> }
        : Provider extends { provide: infer Token; inject: infer Dependencies extends Tokens }
            ? Provider extends { useClass: infer Class extends ServiceClass }
                ? { useClass: new (...dependencies: Values<Dependencies>) => ValueOf<Token>; lifecycle?: ClassLifecycle<InstanceType<Class>> }
                : { useFactory(this: void, ...dependencies: Values<Dependencies>): ValueOf<Token> }
            : never;

export type CheckedProviders<Providers extends readonly ProviderDeclaration[], InferConstructor extends boolean = false> = {
    [Key in keyof Providers]: Providers[Key] & CheckedProvider<Providers[Key], InferConstructor>;
};

export function createServiceProvider(declaration: ProviderDeclaration): ServiceProvider {
    if ("prototype" in declaration) return { token: declaration, dependencies: [], create: () => new declaration() };
    const token = declaration.provide;
    if (declaration.useValue !== undefined) return provide(token, { useValue: declaration.useValue });
    const dependencies = declaration.inject;
    const factory = declaration.useFactory;
    if (factory) return { token, dependencies, create: values => factory(...values as OwnedReadonlyArray<never>) };
    const Service = declaration.useClass;
    return {
        token, dependencies, create: values => new Service(...values as OwnedReadonlyArray<never>),
        lifecycle: declaration.lifecycle as ClassLifecycle<object> | undefined,
    };
}

export type ServiceExports = Readonly<Record<string, ServiceToken<object>>>;
export type PublicServices<Exports extends ServiceExports> = {
    readonly [Key in keyof Exports]: ValueOf<Exports[Key]>;
};

export interface ServiceProvider {
    readonly token: ServiceToken<object>;
    readonly dependencies: Tokens;
    create(this: void, dependencies: readonly object[]): object;
    readonly lifecycle?: ClassLifecycle<object>;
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
        create: values => options.useFactory(...values as OwnedReadonlyArray<never>),
    };
}

interface PendingProvider {
    scope: RuntimeScope;
    lifecycle: ClassLifecycle<object>;
    instance: object;
}

export function resolveProviders<Exports extends ServiceExports>(moduleId: string,
    providers: readonly ServiceProvider[], publicTokens: Exports,
    imported: ReadonlyMap<ServiceToken<object>, object> = new Map(),
    resolveInput?: (this: void, token: ServiceToken<object>) => Result<object> | undefined,
    resolveScope?: (this: void) => Result<RuntimeScope>, feature?: FeatureLifecycle,
    ready?: (this: void, resolve: (this: void, token: ServiceToken<object>) => Result<object>) => Result<void>): Result<PublicServices<Exports>> {
    const definitions = new Map<ServiceToken<object>, ServiceProvider>();
    const inherited = imported as OwnedMap<ServiceToken<object>, object>;
    const values = new Map(inherited);
    const declarations = providers as OwnedReadonlyArray<ServiceProvider>;
    const path: ServiceToken<object>[] = [];
    let pending: OwnedArray<PendingProvider> | undefined;

    for (const provider of declarations) {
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
            const chain: string[] = [];
            for (let index = cycle; index < path.length; index++) chain.push(path[index].name);
            chain.push(token.name);
            return fail(`Module ${moduleId}: circular provider dependency ${chain.join(" -> ")}`);
        }

        path.push(token);
        const dependencies: object[] = [];
        for (const dependency of provider.dependencies as OwnedReadonlyArray<ServiceToken<object>>) {
            const result = resolve(dependency);
            if (!result.ok) {
                path.pop();
                return result;
            }
            dependencies.push(result.value);
        }
        const lifecycle = provider.lifecycle;
        if (feature === undefined && (lifecycle?.enable !== undefined || lifecycle?.disable !== undefined)) {
            path.pop();
            return fail("Provider feature hooks need a feature module: " + token.name);
        }
        const scope = lifecycle === undefined ? undefined : resolveScope?.();
        if (lifecycle !== undefined && scope === undefined) {
            path.pop();
            return fail("Class lifecycle needs a module scope: " + token.name);
        }
        if (scope?.ok === false) {
            path.pop();
            return scope;
        }

        const instance = provider.create(dependencies);
        path.pop();
        if (lifecycle !== undefined && scope?.ok === true) {
            const destroy = lifecycle.destroy;
            if (destroy !== undefined) {
                const registered = scope.value.onDispose(() => destroy(instance));
                if (!registered.ok) {
                    destroy(instance);
                    return registered;
                }
            }
            pending ??= ownedArray<PendingProvider>();
            pending.push({ scope: scope.value, lifecycle, instance });
        }
        values.set(token, instance);
        return ok(instance);
    }

    for (const token of Object.values(publicTokens)) {
        if (!definitions.has(token) && !inherited.has(token)) {
            return fail(`Module ${moduleId}: cannot export unregistered provider ${token.name}`);
        }
    }
    for (const provider of declarations) {
        const result = resolve(provider.token);
        if (!result.ok) return result;
    }
    if (pending !== undefined) {
        for (const entry of pending) {
            const { lifecycle, instance, scope } = entry;
            if (!scope.isActive()) return fail("Module scope closed before initialization");
            const initialized = lifecycle.initialize?.(instance);
            if (initialized?.ok === false) return initialized;
            if (!scope.isActive()) return fail("Module scope closed during initialization");
        }

        const readInput: ResolveProviderInput = <Value extends object>(token: ServiceToken<Value>) =>
            (resolveInput?.(token) as Result<Value> | undefined) ?? fail("Missing activation input: " + token.name);
        if (feature !== undefined) {
            for (const entry of pending) {
                const { lifecycle, instance } = entry;
                const { enable, disable, subscribe } = lifecycle;
                if (enable === undefined && disable === undefined && subscribe === undefined) continue;
                feature.add({
                    enable: enable === undefined ? undefined : scope => enable(instance, scope),
                    disable: disable === undefined ? undefined : () => disable(instance),
                    subscribe: subscribe === undefined ? undefined : (scope, ready) => subscribe(instance, scope, ready, readInput),
                });
            }
        } else {
            let active = false;
            for (const entry of pending) {
                const { lifecycle, instance, scope } = entry;
                const subscribed = lifecycle.subscribe?.(instance, scope, () => active && scope.isActive(), readInput);
                if (subscribed?.ok === false) return subscribed;
                if (!scope.isActive()) return fail("Module scope closed during subscription");
            }
            active = true;
        }
    }

    // Stores open after every provider and its lifecycle, so their setup can inject initialized services.
    if (ready !== undefined) {
        const injected = ready(token => resolve(token));
        if (!injected.ok) return injected;
    }
    const exports: Record<string, object> = {};
    for (const [name, token] of Object.entries(publicTokens)) {
        const result = resolve(token);
        if (!result.ok) return result;
        exports[name] = result.value;
    }
    return ok(exports as PublicServices<Exports>);
}
