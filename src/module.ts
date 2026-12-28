import { direct, fail, ok, type Protect, type Result } from "./result";
import { createServiceProvider, resolveProviders, serviceToken, type CheckedProviders, type ProviderDeclaration,
    type PublicServices, type ServiceExports, type ServiceProvider, type ServiceToken } from "./providers";
import { registerBoundary, type ErrorCapture } from "./error-capture";
import { Scope } from "./reactivity";
import type { HostScope, RuntimeScope } from "./runtime";
import type { ScheduledStore, SchedulingPolicy } from "./scheduling";
import { createFeatureLifecycle, type FeatureLifecycle } from "./feature-scope";
import type { OwnedReadonlyArray } from "./owned-collections";
import { createStoreHost, openModuleStores, type AnyStoreFactory, type StoreHost } from "./store-host";
import { mountModuleUi, type ModuleReplacement, type ModuleUi } from "./module-ui";

export interface ModuleContext<Services extends object> {
    readonly services: Readonly<Services>;
}

export interface ModuleInput<Value extends object> extends ServiceToken<Value> {
    readonly kind: "input";
    readonly id: string;
}

export interface ModuleDeclaration<Exports extends object> {
    readonly onError?: ErrorCapture;
    readonly scheduling?: SchedulingPolicy;
    readonly kind: "module";
    readonly id: string;
    readonly serviceExports?: ServiceExports;
    readonly feature?: boolean;
    readonly initialize: (this: void, resolve: ResolveModule, scope?: ResolveModuleScope,
        attachFeature?: (this: void, controller: FeatureLifecycle) => void, stores?: StoreHost) => Result<Readonly<Exports>>;
}

declare const moduleExports: unique symbol;

type DecoratedModule<Exports extends object> = abstract new () => { readonly [moduleExports]: Readonly<Exports> };
type PlainModule = abstract new () => { readonly [moduleExports]?: never };
type ModuleDependency<Exports extends object> = ModuleDeclaration<Exports> | DecoratedModule<Exports>
    | (keyof Exports extends never ? PlainModule : never);

export declare abstract class ModuleType<Definition extends { readonly exports: ServiceExports } =
    { readonly exports: Record<never, never> }> {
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

/** Public metadata for a module declared with @Module. */
export interface ModuleMetadata extends ModuleUi {
    readonly onError?: ErrorCapture;
    /** One policy for this module, or opt in just the selected stores. */
    readonly scheduling?: SchedulingPolicy | { readonly stores: readonly ScheduledStore[] };
    /** Stable, unique identifier within the addon's module graph. */
    readonly id: string;
    readonly imports?: readonly ModuleDependency<object>[];
    readonly feature?: boolean;
    /** Services owned by the module. Defaults to an empty list. */
    readonly providers?: readonly ProviderDeclaration[];
    /** Stores this module owns. They open when the module activates, and their setup can inject the module's services. */
    readonly stores?: readonly AnyStoreFactory[];
    /** Public service tokens. Defaults to no public services. */
    readonly exports?: ServiceExports;
}

interface DeclarativeModuleOptions<Providers extends readonly ProviderDeclaration[], Exports extends ServiceExports,
    InferConstructor extends boolean = false> extends ModuleMetadata {
    readonly providers?: Providers & NoInfer<CheckedProviders<Providers, InferConstructor>>;
    readonly exports?: Exports;
}

/** Mark a class whose constructor tokens are resolved by the build. */
export declare function Injectable(): <Target extends abstract new (...dependencies: never[]) => object>(this: void, target: Target) => void;

/** Supply the runtime token for a constructor parameter with an erased type. */
export declare function Inject<Value extends object>(token: ServiceToken<Value>):
    (this: void, target: object, propertyKey: string | symbol | undefined, parameterIndex: number) => void;

type NoExports = Record<never, never>;
type ModuleDecorator<Exports extends ServiceExports> = <Target extends DecoratedModule<PublicServices<Exports>> | PlainModule>(this: void, target: Target &
    (Target extends DecoratedModule<object>
        ? PublicServices<Exports> extends InstanceType<Target>[typeof moduleExports] ? unknown : never
        : keyof Exports extends never ? unknown : never)) => void;

/** Build-time declaration. The build replaces a decorated class with its module descriptor. */
export declare function Module<const Providers extends readonly ProviderDeclaration[], const Exports extends ServiceExports = NoExports>(
    definition: DeclarativeModuleOptions<Providers, Exports, true>,
): ModuleDecorator<Exports>;

/** @internal Used by the build and by legacy module declarations. */
export function defineModule<const Providers extends readonly ProviderDeclaration[], const Exports extends ServiceExports = NoExports>(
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
    if (!("id" in definition)) return { exports: definition.exports({ services: definition.imports }) };
    if (typeof definition.providers !== "function") {
        const module = definition as DeclarativeModuleOptions<readonly ProviderDeclaration[], ServiceTokens>;
        return createServiceModule(module.id, module.imports ?? [], module.providers ?? [], module.exports ?? ({} as ServiceTokens), module.feature, module.stores, module);
    }
    const legacy = definition as ModuleOptions<Dependencies, Providers, Exports> | ServiceModuleOptions<Dependencies, ServiceTokens>;
    return {
        kind: "module",
        id: legacy.id,
        serviceExports: typeof legacy.exports === "function" ? undefined : legacy.exports,
        initialize(this: void, resolve, scope) {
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
    providers: readonly ProviderDeclaration[], exports: Exports, feature?: boolean,
    stores?: readonly AnyStoreFactory[], ui?: ModuleMetadata): ModuleDeclaration<PublicServices<Exports>> {
    const scheduling = ui?.scheduling;
    const selected = scheduling !== undefined && "stores" in scheduling ? scheduling.stores : undefined;
    return {
        kind: "module",
        onError: ui?.onError,
        scheduling: scheduling !== undefined && "work" in scheduling ? scheduling : undefined,
        id,
        serviceExports: exports,
        feature,
        initialize(this: void, resolve, scope, attachFeature, storeHost) {
            const imported = new Map<ServiceToken<object>, object>();
            const seen = new Set<ModuleDeclaration<object>>();
            for (const reference of imports as OwnedReadonlyArray<ModuleDependency<object>>) {
                const dependency = reference as ModuleDeclaration<object>;
                if (seen.has(dependency)) continue;
                seen.add(dependency);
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
            let lifecycle: FeatureLifecycle | undefined;
            if (feature === true) {
                if (scope === undefined || attachFeature === undefined) return fail("Feature requires a module container and scope: " + id);
                const owning = scope();
                if (!owning.ok) return owning;
                // This lifecycle must release its active child before any module provider is destroyed.
                const created = createFeatureLifecycle(owning.value);
                if (!created.ok) return created;
                lifecycle = created.value;
            }
            const declarations = providers as OwnedReadonlyArray<ProviderDeclaration>;
            const owned = stores as OwnedReadonlyArray<AnyStoreFactory> | undefined;
            const replacements = ui?.replaces as OwnedReadonlyArray<ModuleReplacement> | undefined;
            const hasReplacements = replacements !== undefined && replacements.length > 0;
            const hasStores = owned !== undefined && owned.length > 0;
            const hasUi = ui !== undefined && (ui.views !== undefined || ui.replaces !== undefined
                || ui.extensions !== undefined || ui.pages !== undefined || ui.window !== undefined);
            // Stores open after the providers, and UI mounts after the stores it reads.
            const ready = !hasStores && !hasUi ? undefined : (inject: (this: void, token: ServiceToken<object>) => Result<object>) => {
                if (scope === undefined || hasStores && storeHost === undefined) return fail("Module " + id + " needs a module container");
                const owning = scope();
                if (!owning.ok) return owning;
                if (hasStores && storeHost !== undefined) {
                    const opened = openModuleStores(storeHost, id, owned, owning.value, inject, selected);
                    if (!opened.ok) return opened;
                }
                if (ui === undefined) return ok(undefined);
                if (!hasReplacements) return mountModuleUi(id, ui, owning.value, inject);
                if (lifecycle !== undefined) {
                    lifecycle.add({ enable: active => mountModuleUi(id, ui, active, inject) });
                    return ok(undefined);
                }
                return mountModuleUi(id, ui, owning.value.fork(), inject);
            };
            const services = resolveProviders(id, declarations.map(provider => createServiceProvider(provider)), exports, imported,
                hostInputs(resolve, scope), scope, lifecycle, ready);
            if (services.ok && lifecycle !== undefined) attachFeature?.(lifecycle);
            return services;
        },
    };
}

/** Feature activation without access to container bindings or store ownership. */
export type Features = Pick<ModuleContainer, "resolve" | "setFeatureEnabled">;

export interface ModuleContainer {
    /** @internal The addon's stores. One instance per store ID across every module of the container. */
    readonly stores: StoreHost;
    readonly bind: <Value extends object>(this: void, input: ModuleInput<Value>, value: NoInfer<Value>) => void;
    readonly resolve: ResolveModule;
    readonly setFeatureEnabled: <Value extends object>(this: void, module: ModuleDependency<Value>, enabled: boolean) => Result<void>;
}

export interface ModuleContainerOptions {
    /** Fork from the host's root scope once for each attempt which injects moduleScope. */
    readonly forkScope: (this: void) => RuntimeScope | undefined;
}

export function createModuleContainer(protect: Protect = direct, options?: ModuleContainerOptions): ModuleContainer {
    const bindings = new Map<string, object>();
    const instances = new Map<string, object>();
    const declared = new Map<string, object>();
    let storeRoot: RuntimeScope | undefined;
    const stores = createStoreHost(() => {
        if (storeRoot === undefined || !storeRoot.isActive()) storeRoot = options?.forkScope();
        return storeRoot;
    });
    const features = new Map<string, FeatureLifecycle>();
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
        const known = declared.get(id);
        if (known !== undefined && known !== reference) return fail(`Duplicate module ID: ${[...path, id].join(" -> ")}. Each module needs its own ID.`);
        const existing = instances.get(id);
        if (existing !== undefined) return ok(existing as Readonly<Value>);
        const cycle = path.indexOf(id);
        if (cycle >= 0) {
            const chain = [...path.slice(cycle), id].join(" -> ");
            const hint = protect === direct ? ". If a factory threw earlier, pass a protect function for rollback." : "";
            return fail(`Circular module dependency: ${chain}${hint}`);
        }

        const policy = reference.scheduling;
        const onError = reference.onError;
        let scope: RuntimeScope | undefined;
        function getScope(): Result<RuntimeScope> {
            if (scope === undefined) {
                scope = options?.forkScope();
                if (scope !== undefined && policy !== undefined) scope.scheduling = policy;
                if (scope !== undefined && onError !== undefined) {
                    const registered = registerBoundary(scope instanceof Scope ? scope : (scope as HostScope).errorOwner, onError);
                    if (!registered.ok) return registered;
                }
            }
            return scope?.isActive() === true ? ok(scope) : fail(`Module ${id}: no active module scope is available`);
        }

        path.push(id);
        declared.set(id, reference);
        const initialized = protect(() => reference.initialize(resolve, getScope,
            reference.feature === true ? feature => { features.set(id, feature); } : undefined, stores));
        let result = initialized.ok ? initialized.value : fail(`Module ${id}: ${initialized.reason}`);
        if (result.ok && reference.feature === true && scope !== undefined) {
            const cleanup = scope.onDispose(() => { features.delete(id); });
            if (!cleanup.ok) result = cleanup;
        }
        if (result.ok) {
            instances.set(id, result.value);
        } else {
            declared.delete(id);
        }
        if (!result.ok && scope !== undefined) {
            if (reference.feature === true) features.delete(id);
            const stopped = protect(scope.dispose);
            const cleanup = stopped.ok ? stopped.value : stopped;
            if (!cleanup.ok) result = fail(`${result.reason}\nModule ${id} cleanup: ${cleanup.reason}`);
        }
        path.pop();
        return result;
    };

    return {
        stores,
        bind: (input, value) => { bindings.set(input.id, value); },
        resolve,
        setFeatureEnabled: (module, enabled) => {
            const reference = module as ModuleDeclaration<object>;
            if (reference.feature !== true) return fail("Module does not have an enable state: " + reference.id);
            let feature = features.get(reference.id);
            if (feature === undefined) {
                if (!enabled) return ok(undefined);
                const initialized = resolve(module);
                if (!initialized.ok) return initialized;
                feature = features.get(reference.id);
            }
            return feature?.setEnabled(enabled) ?? fail("Module feature scope is closed: " + reference.id);
        },
    };
}
