import { direct, fail, ok, type Protect, type Result } from "./result";
import { createServiceProvider, resolveProviders, serviceToken, type CheckedProviders, type ProviderDeclaration,
    type PublicServices, type ServiceExports, type ServiceProvider, type ServiceToken } from "./providers";
import type { RuntimeScope } from "./runtime";

export interface ModuleContext<Services extends object> {
    readonly services: Readonly<Services>;
}

export interface ModuleInput<Value extends object> extends ServiceToken<Value> {
    readonly kind: "input";
    readonly id: string;
}

export interface ModuleDeclaration<Exports extends object> {
    readonly kind: "module";
    readonly id: string;
    readonly serviceExports?: ServiceExports;
    readonly initialize: (this: void, resolve: ResolveModule, scope?: ResolveModuleScope) => Result<Readonly<Exports>>;
}

declare const moduleExports: unique symbol;

type DecoratedModule<Exports extends object> = abstract new () => { readonly [moduleExports]: Readonly<Exports> };
type ModuleDependency<Exports extends object> = ModuleDeclaration<Exports> | DecoratedModule<Exports>;

export declare abstract class ModuleType<Definition extends { readonly exports: ServiceExports }> {
    readonly [moduleExports]: PublicServices<Definition["exports"]>;
}

export type ModuleReference<Value extends object> = ModuleDependency<Value> | ModuleInput<Value>;
export type ResolveModule = <Value extends object>(this: void, reference: ModuleReference<Value>) => Result<Readonly<Value>>;

type ResolveModuleScope = (this: void) => Result<RuntimeScope>;

type Imports = Record<string, ModuleReference<object>>;
type Services<Dependencies extends Imports> = {
    readonly [Key in keyof Dependencies]: Dependencies[Key] extends ModuleReference<infer Value> ? Readonly<Value> : never;
};

export interface ModuleOptions<Dependencies extends Imports, Providers extends object, Exports extends object> {
    readonly id: string;
    readonly imports: (this: void) => Dependencies;
    readonly providers: (this: void, context: ModuleContext<Services<Dependencies>>) => Providers;
    readonly exports: (this: void, providers: Readonly<Providers>, context: ModuleContext<Services<Dependencies>>) => Exports;
}

interface ServiceModuleOptions<Dependencies extends Record<string, ModuleDependency<object>>, Exports extends ServiceExports> {
    readonly id: string;
    readonly imports: (this: void) => Dependencies;
    readonly providers: (this: void, context: ModuleContext<Services<Dependencies>>) => readonly ServiceProvider[];
    readonly exports: Exports;
}

export function moduleInput<Value extends object>(id: string): ModuleInput<Value> {
    return { kind: "input", id, name: id };
}

/** The scope of the module declaring the provider. Each resolution attempt owns its own scope. */
export const moduleScope = serviceToken<RuntimeScope>("module scope");

export interface ModuleDefinition<Imports extends object, Exports extends object> {
    readonly imports: Imports;
    readonly exports: (this: void, context: ModuleContext<Imports>) => Exports;
}

export interface Module<Exports extends object> {
    readonly exports: Readonly<Exports>;
}

interface DeclarativeModuleOptions<Providers extends readonly ProviderDeclaration[], Exports extends ServiceExports,
    InferConstructor extends boolean = false> {
    readonly id: string;
    readonly imports?: readonly ModuleDependency<object>[];
    readonly providers: Providers & NoInfer<CheckedProviders<Providers, InferConstructor>>;
    readonly exports: Exports;
}

/** Mark a class whose constructor tokens are resolved by the build. */
export declare function Injectable(): <Target extends abstract new (...dependencies: never[]) => object>(this: void, target: Target) => void;

/** Supply the runtime token for a constructor parameter with an erased type. */
export declare function Inject<Value extends object>(token: ServiceToken<Value>):
    (this: void, target: object, propertyKey: string | symbol | undefined, parameterIndex: number) => void;

/** Build-time declaration. The build replaces a decorated class with its module descriptor. */
export declare function Module<const Providers extends readonly ProviderDeclaration[], const Exports extends ServiceExports>(
    definition: DeclarativeModuleOptions<Providers, Exports, true>,
): <Target extends DecoratedModule<PublicServices<Exports>>>(this: void, target: Target &
    (PublicServices<Exports> extends InstanceType<Target>[typeof moduleExports] ? unknown : never)) => void;

/** @internal Used by the build and by legacy module declarations. */
export function defineModule<const Providers extends readonly ProviderDeclaration[], const Exports extends ServiceExports>(
    definition: DeclarativeModuleOptions<Providers, Exports>,
): ModuleDeclaration<PublicServices<Exports>>;
export function defineModule<Dependencies extends Record<string, ModuleDependency<object>>, Exports extends ServiceExports>(
    definition: ServiceModuleOptions<Dependencies, Exports>,
): ModuleDeclaration<PublicServices<Exports>>;
export function defineModule<Dependencies extends Imports, Providers extends object, Exports extends object>(
    definition: ModuleOptions<Dependencies, Providers, Exports>,
): ModuleDeclaration<Exports>;
/** Eager composition for existing entry points. */
export function defineModule<Imports extends object, Exports extends object>(
    definition: ModuleDefinition<Imports, Exports>,
): Module<Exports>;
export function defineModule<
    Dependencies extends Record<string, ModuleDependency<object>>, Providers extends object, Values extends object,
    Exports extends object, ServiceTokens extends ServiceExports,
>(
    definition: ModuleOptions<Dependencies, Providers, Exports> | ModuleDefinition<Values, Exports>
        | ServiceModuleOptions<Dependencies, ServiceTokens> | DeclarativeModuleOptions<readonly ProviderDeclaration[], ServiceTokens>,
): ModuleDeclaration<Exports | PublicServices<ServiceTokens>> | Module<Exports> {
    if (!("providers" in definition)) return { exports: definition.exports({ services: definition.imports }) };
    if (typeof definition.providers !== "function") {
        const module = definition as DeclarativeModuleOptions<readonly ProviderDeclaration[], ServiceTokens>;
        return createServiceModule(module.id, module.imports ?? [], module.providers, module.exports);
    }
    const legacy = definition as ModuleOptions<Dependencies, Providers, Exports> | ServiceModuleOptions<Dependencies, ServiceTokens>;
    return {
        kind: "module",
        id: legacy.id,
        serviceExports: typeof legacy.exports === "function" ? undefined : legacy.exports,
        initialize(resolve, scope) {
            const dependencies = legacy.imports();
            const services: Record<string, object> = {};
            for (const alias of Object.keys(dependencies)) {
                const dependency = dependencies[alias];
                if (!dependency) return fail(`Module ${legacy.id} has an undefined import: ${alias}`);
                const result = resolve(dependency);
                if (!result.ok) return result;
                services[alias] = result.value;
            }
            const context: ModuleContext<Services<Dependencies>> = { services: services as Services<Dependencies> };
            if (typeof legacy.exports !== "function") {
                const module = legacy as ServiceModuleOptions<Dependencies, ServiceTokens>;
                return resolveProviders(module.id, module.providers(context), module.exports, undefined, hostInputs(resolve, scope));
            }
            const module = legacy as ModuleOptions<Dependencies, Providers, Exports>;
            return ok(module.exports(module.providers(context), context));
        },
    };
}

function hostInputs(resolve: ResolveModule, scope?: ResolveModuleScope) {
    return (token: ServiceToken<object>) => {
        if (token === moduleScope) return scope?.() ?? fail("No module scope is available");
        return !("prototype" in token) && "kind" in token && token.kind === "input" ? resolve(token as ModuleInput<object>) : undefined;
    };
}

function createServiceModule<Exports extends ServiceExports>(id: string, imports: readonly ModuleDependency<object>[],
    providers: readonly ProviderDeclaration[], exports: Exports): ModuleDeclaration<PublicServices<Exports>> {
    return {
        kind: "module",
        id,
        serviceExports: exports,
        initialize(resolve, scope) {
            const imported = new Map<ServiceToken<object>, object>();
            const seen = new Set<string>();
            for (const reference of imports) {
                const dependency = reference as ModuleDeclaration<object>;
                if (seen.has(dependency.id)) continue;
                seen.add(dependency.id);
                const resolved = resolve(dependency);
                if (!resolved.ok) return resolved;
                const services = resolved.value as Record<string, object | undefined>;
                for (const [name, token] of Object.entries(dependency.serviceExports ?? {})) {
                    const service = services[name];
                    if (service === undefined) return fail(`Module ${dependency.id}: missing export ${name}`);
                    const previous = imported.get(token);
                    if (previous !== undefined && previous !== service) return fail(`Module ${id}: ambiguous import ${token.name}`);
                    imported.set(token, service);
                }
            }
            return resolveProviders(id, providers.map(provider => createServiceProvider(provider)), exports, imported,
                hostInputs(resolve, scope), scope);
        },
    };
}

export interface ModuleContainer {
    readonly bind: <Value extends object>(this: void, input: ModuleInput<Value>, value: NoInfer<Value>) => void;
    readonly resolve: ResolveModule;
}

export interface ModuleContainerOptions {
    /** Fork from the host's root scope once for each attempt which injects moduleScope. */
    readonly forkScope: (this: void) => RuntimeScope | undefined;
}

export function createModuleContainer(protect: Protect = direct, options?: ModuleContainerOptions): ModuleContainer {
    const bindings = new Map<string, object>();
    const instances = new Map<string, object>();
    const path: string[] = [];

    const resolve: ResolveModule = <Value extends object>(module: ModuleReference<Value>) => {
        const reference = module as ModuleDeclaration<Value> | ModuleInput<Value>;
        const { id } = reference;
        if (reference.kind === "input") {
            const value = bindings.get(id);
            return value === undefined
                ? fail(`Missing module input: ${[...path, id].join(" -> ")}`)
                : ok(value as Readonly<Value>);
        }
        const existing = instances.get(id);
        if (existing !== undefined) return ok(existing as Readonly<Value>);
        const cycle = path.indexOf(id);
        if (cycle >= 0) {
            const chain = [...path.slice(cycle), id].join(" -> ");
            const hint = protect === direct ? ". If a factory threw earlier, pass a protect function for rollback." : "";
            return fail(`Circular module dependency: ${chain}${hint}`);
        }

        let scope: RuntimeScope | undefined;
        function getScope(): Result<RuntimeScope> {
            scope ??= options?.forkScope();
            return scope?.isActive() === true ? ok(scope) : fail(`Module ${id}: no active module scope is available`);
        }

        path.push(id);
        const initialized = protect(() => reference.initialize(resolve, getScope));
        let result = initialized.ok ? initialized.value : fail(`Module ${id}: ${initialized.reason}`);
        if (result.ok) {
            instances.set(id, result.value);
        } else if (scope !== undefined) {
            const stopped = protect(scope.dispose);
            const cleanup = stopped.ok ? stopped.value : stopped;
            if (!cleanup.ok) result = fail(`${result.reason}\nModule ${id} cleanup: ${cleanup.reason}`);
        }
        path.pop();
        return result;
    };

    return {
        bind: (input, value) => { bindings.set(input.id, value); },
        resolve,
    };
}
