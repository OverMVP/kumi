import { direct, fail, ok, type Protect, type Result } from "./result";
import { resolveProviders, type PublicServices, type ServiceExports, type ServiceProvider } from "./providers";

export interface ModuleContext<Services extends object> {
    readonly services: Readonly<Services>;
}

export interface ModuleInput<Value extends object> {
    readonly kind: "input";
    readonly id: string;
    readonly valueType?: Value;
}

export interface ModuleDeclaration<Exports extends object> {
    readonly kind: "module";
    readonly id: string;
    readonly initialize: (this: void, resolve: ResolveModule) => Result<Readonly<Exports>>;
}

export type ModuleReference<Value extends object> = ModuleDeclaration<Value> | ModuleInput<Value>;
export type ResolveModule = <Value extends object>(this: void, reference: ModuleReference<Value>) => Result<Readonly<Value>>;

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

interface ServiceModuleOptions<Dependencies extends Record<string, ModuleDeclaration<object>>, Exports extends ServiceExports> {
    readonly id: string;
    readonly imports: (this: void) => Dependencies;
    readonly providers: (this: void, context: ModuleContext<Services<Dependencies>>) => readonly ServiceProvider[];
    readonly exports: Exports;
}

export function moduleInput<Value extends object>(id: string): ModuleInput<Value> {
    return { kind: "input", id };
}

export interface ModuleDefinition<Imports extends object, Exports extends object> {
    readonly imports: Imports;
    readonly exports: (this: void, context: ModuleContext<Imports>) => Exports;
}

export interface Module<Exports extends object> {
    readonly exports: Readonly<Exports>;
}

export function defineModule<Dependencies extends Record<string, ModuleDeclaration<object>>, Exports extends ServiceExports>(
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
    Dependencies extends Record<string, ModuleDeclaration<object>>, Providers extends object, Values extends object,
    Exports extends object, ServiceTokens extends ServiceExports,
>(
    definition: ModuleOptions<Dependencies, Providers, Exports> | ModuleDefinition<Values, Exports>
        | ServiceModuleOptions<Dependencies, ServiceTokens>,
): ModuleDeclaration<Exports | PublicServices<ServiceTokens>> | Module<Exports> {
    if (!("providers" in definition)) return { exports: definition.exports({ services: definition.imports }) };
    return {
        kind: "module",
        id: definition.id,
        initialize(resolve) {
            const dependencies = definition.imports();
            const services: Record<string, object> = {};
            for (const alias of Object.keys(dependencies)) {
                const dependency = dependencies[alias];
                if (!dependency) return fail(`Module ${definition.id} has an undefined import: ${alias}`);
                const result = resolve(dependency);
                if (!result.ok) return result;
                services[alias] = result.value;
            }
            const context: ModuleContext<Services<Dependencies>> = { services: services as Services<Dependencies> };
            if (typeof definition.exports !== "function") {
                const module = definition as ServiceModuleOptions<Dependencies, ServiceTokens>;
                return resolveProviders(module.id, module.providers(context), module.exports);
            }
            const module = definition as ModuleOptions<Dependencies, Providers, Exports>;
            return ok(module.exports(module.providers(context), context));
        },
    };
}

export interface ModuleContainer {
    readonly bind: <Value extends object>(this: void, input: ModuleInput<Value>, value: NoInfer<Value>) => void;
    readonly resolve: ResolveModule;
}

export function createModuleContainer(protect: Protect = direct): ModuleContainer {
    const bindings = new Map<string, object>();
    const instances = new Map<string, object>();
    const path: string[] = [];

    const resolve: ResolveModule = <Value extends object>(reference: ModuleReference<Value>) => {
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
        if (cycle >= 0) return fail(`Circular module dependency: ${[...path.slice(cycle), id].join(" -> ")}`);

        path.push(id);
        const initialized = protect(() => reference.initialize(resolve));
        path.pop();
        if (!initialized.ok) return fail(`Module ${id}: ${initialized.reason}`);
        if (initialized.value.ok) instances.set(id, initialized.value.value);
        return initialized.value;
    };

    return {
        bind: (input, value) => { bindings.set(input.id, value); },
        resolve,
    };
}
