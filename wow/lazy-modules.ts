import type { ModuleDeclaration, ModuleInput, ModuleReference } from "../src/module";
import { moduleInput } from "../src/module";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { fail, ok, type Result } from "../src/result";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { protect } from "./protect";
import type { AddonContext } from "./start-addon";

declare const lazyAddonOwner: object | undefined;

type ModuleExports<Module> = Module extends ModuleReference<infer Value> ? Value : never;
type LoadableModule = Exclude<ModuleReference<object>, ModuleInput<object>>;
type ModuleEntry = { readonly addon: string; module?: LoadableModule };

export type LazyModuleStatus = "idle" | "loading" | "ready" | "error";

export interface LazyModule<Value extends object> {
    readonly status: ReadonlyRef<LazyModuleStatus>;
    readonly error: ReadonlyRef<string | undefined>;
    load(this: void): Result<Readonly<Value>>;
}

export interface LazyModules {
    get<Module extends LoadableModule>(this: void, id: string): LazyModule<ModuleExports<Module>>;
}

export const addonLazyModules = moduleInput<LazyModules>("kumi/wow/lazy-modules");

function readEntry(id: string): ModuleEntry | undefined {
    return rawField<ModuleEntry>(rawField(lazyAddonOwner, "KumiLazyModules"), id);
}

/** @internal Called by generated load-on-demand entries. */
export function registerLazyModule(this: void, id: string, module: LoadableModule): void {
    if ((module as ModuleDeclaration<object>).kind !== "module") throw new Error("Expected a Kumi module for " + id);
    const entry = readEntry(id);
    if (entry === undefined || entry.module !== undefined) throw new Error("Cannot register lazy module " + id);
    entry.module = module;
}

/** Install the CLI's lazy-module manifest in the root container before root activation. */
export function prepareLazyModules(this: void, { modules, scope }: AddonContext): void {
    if (rawField(lazyAddonOwner, "KumiLazyModules") === undefined) {
        throw new Error("Declare lazy modules in kumi.config.ts and build with kumi build");
    }

    const handles = new Map<string, LazyModule<object>>();
    function createHandle(id: string): LazyModule<object> {
        const status = ref<LazyModuleStatus>("idle");
        const error = ref<string | undefined>(undefined);
        let value: Readonly<object> | undefined;
        function activate(): Result<Readonly<object>> {
            const entry = readEntry(id);
            if (entry === undefined) return fail("Unknown lazy module " + id);
            if (entry.module === undefined) {
                if (reveal(api.InCombatLockdown()) !== false) return fail("Cannot load " + id + " during combat");
                const loader = api.C_AddOns?.LoadAddOn;
                if (typeof loader !== "function") return fail("LoadOnDemand is unavailable");
                const [loaded, reason] = loader(entry.addon);
                if (reveal(loaded) !== true) return fail("Could not load " + entry.addon + ": " + (reveal(reason) ?? "unknown error"));
            }
            const module = entry.module;
            return module === undefined ? fail("The addon did not register lazy module " + id) : modules.resolve(module);
        }

        return {
            status, error,
            load() {
                if (!scope.isActive()) return fail("The addon runtime is disposed");
                if (value !== undefined) return ok(value);
                if (status.value === "loading") return fail("Circular load of lazy module " + id);
                status.value = "loading";
                error.value = undefined;
                const attempted = protect(activate);
                const result = attempted.ok ? attempted.value : attempted;
                if (result.ok) {
                    value = result.value;
                    status.value = "ready";
                } else {
                    error.value = result.reason;
                    status.value = "error";
                }
                return result;
            },
        };
    }

    modules.bind(addonLazyModules, {
        get<Module extends LoadableModule>(this: void, id: string): LazyModule<ModuleExports<Module>> {
            let handle = handles.get(id);
            if (handle === undefined) {
                handle = createHandle(id);
                handles.set(id, handle);
            }
            return handle as LazyModule<ModuleExports<Module>>;
        },
    });
}
