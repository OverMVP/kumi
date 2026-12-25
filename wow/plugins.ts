import type { ModuleContainer, ModuleDeclaration, ModuleInput, ModuleReference } from "../src/module";
import { computed } from "../src/reactive-scope";
import { ref, type SignalRef } from "../src/reactivity";
import { fail, ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { ownedMap, type OwnedMap } from "../src/owned-collections";
import { defineStore, readonly } from "../state/setup-store";
import { addonManifest, type AddonManifest, type PluginManifest } from "./addon-manifest";
import { api, reveal } from "./native";
import { protect } from "./protect";

type LoadableModule = Exclude<ModuleReference<object>, ModuleInput<object>>;
type ModuleExports<Module> = Module extends ModuleReference<infer Value> ? Value : never;

/**
 * The plugins declared in kumi.config.ts, keyed by ID. `kumi check` and `kumi build` fill this in from
 * `build/kumi/plugins.d.ts`, so `usePlugins().load("history")` knows the plugin's services.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-interface
export interface KumiPlugins {}

/** A plugin ID from kumi.config.ts. Any string until the project declares plugins. */
export type PluginId = [keyof KumiPlugins] extends [never] ? string : Extract<keyof KumiPlugins, string>;
/** The public services of a plugin's module. */
export type PluginServices<Id extends string> = Id extends keyof KumiPlugins ? Readonly<ModuleExports<KumiPlugins[Id]>> : Readonly<object>;

/**
 * - `"off"`: turned off in the addon list.
 * - `"waiting"`: turned on but not running yet. A demand plugin waits for `load()`, a startup plugin for a reload.
 * - `"loading"`, `"ready"`, `"error"`: the plugin is starting, running, or failed with `error`.
 */
export type PluginStatus = "off" | "waiting" | "loading" | "ready" | "error";

export interface PluginInfo {
    readonly id: PluginId;
    readonly addon: string;
    readonly title: string;
    readonly notes: string;
    readonly load: "startup" | "demand";
    /** The saved choice in the addon list. A change applies after `/reload`, or at `load()` for a demand plugin. */
    readonly enabled: boolean;
    readonly status: PluginStatus;
    readonly error?: string;
}

interface PluginState {
    readonly manifest: PluginManifest;
    readonly enabled: SignalRef<boolean>;
    readonly status: SignalRef<PluginStatus>;
    readonly error: SignalRef<string | undefined>;
    /** Whether the plugin's code was running when the UI loaded. */
    readonly running: boolean;
    services?: object;
}

interface PluginHost {
    readonly modules: ModuleContainer;
    readonly scope: RuntimeScope;
    readonly manifest: AddonManifest;
    readonly states: OwnedMap<string, PluginState>;
}

let host: PluginHost | undefined;

function playerName() {
    const read = api.UnitName;
    if (typeof read !== "function") return undefined;
    const [name] = read("player");
    const value = reveal(name);
    return typeof value === "string" && value !== "" ? value : undefined;
}

function savedEnabled(addon: string) {
    const state = reveal(api.C_AddOns?.GetAddOnEnableState?.(addon, playerName() ?? ""));
    return typeof state === "number" ? state > 0 : true;
}

function inCombat() {
    return reveal(api.InCombatLockdown?.()) === true;
}

function activate(state: PluginState, modules: ModuleContainer, manifest: AddonManifest): Result<object> {
    const module = manifest.registered[state.manifest.id] as LoadableModule | undefined;
    if (module === undefined) {
        const failure = manifest.failures[state.manifest.id];
        return fail(failure === undefined ? "Plugin " + state.manifest.id + " did not register its module"
            : "Plugin " + state.manifest.id + " failed while its file loaded: " + failure + ". Reload the UI after updating it.");
    }
    const attempted = protect(() => modules.resolve(module));
    const resolved = attempted.ok ? attempted.value : attempted;
    if (!resolved.ok) return resolved;
    return ok(resolved.value);
}

function settle(state: PluginState, result: Result<object>) {
    if (result.ok) {
        state.services = result.value;
        state.error.value = undefined;
        state.status.value = "ready";
    } else {
        state.error.value = result.reason;
        state.status.value = "error";
    }
}

/** @internal Called by a plugin's generated entry when WoW runs its file. */
export function registerPlugin(this: void, id: string, module: LoadableModule): void {
    const manifest = addonManifest();
    if (manifest === undefined) throw new Error("Plugin " + id + " needs the Kumi manifest of its addon");
    if ((module as ModuleDeclaration<object>).kind !== "module") throw new Error("Plugin " + id + " must export a Kumi module");
    if (manifest.registered[id] !== undefined) throw new Error("Plugin " + id + " registered twice");
    manifest.registered[id] = module;
}

/** @internal Start the startup plugins once the root module is active. One failing plugin does not stop the others. */
export function startPlugins(this: void, modules: ModuleContainer, scope: RuntimeScope, report: (this: void, failure: Failure) => void): void {
    const manifest = addonManifest();
    if (manifest === undefined) return;
    manifest.started = true;
    const states = ownedMap<string, PluginState>();
    for (let index = 0; index < manifest.plugins.length; index++) {
        const plugin = manifest.plugins[index];
        const registered = manifest.registered[plugin.id] !== undefined || manifest.failures[plugin.id] !== undefined;
        const enabled = savedEnabled(plugin.addon);
        states.set(plugin.id, {
            manifest: plugin,
            enabled: ref(enabled),
            status: ref<PluginStatus>(enabled ? "waiting" : "off"),
            error: ref<string | undefined>(undefined),
            running: registered,
        });
    }
    host = { modules, scope, manifest, states };
    for (let index = 0; index < manifest.plugins.length; index++) {
        const plugin = manifest.plugins[index];
        const state = states.get(plugin.id);
        if (state === undefined || plugin.load !== "startup" || !state.running) continue;
        settle(state, activate(state, modules, manifest));
        if (state.status.value === "error") report(fail("Plugin " + plugin.id + ": " + (state.error.value ?? "failed")));
    }
}

function loadPlugin(id: string): Result<object> {
    const current = host;
    if (current === undefined) return fail("Plugins are available after the addon starts");
    if (!current.scope.isActive()) return fail("The addon has stopped");
    const state = current.states.get(id);
    if (state === undefined) return fail("Unknown plugin " + id + ". Declare it in kumi.config.ts.");
    const status = state.status.value;
    if (status === "ready" && state.services !== undefined) return ok(state.services);
    if (status === "loading") return fail("Plugin " + id + " is already loading");
    if (!state.enabled.value) return fail("Plugin " + id + " is turned off. Turn it on in the plugin list.");
    if (state.manifest.load === "startup" && !state.running) return fail("Plugin " + id + " starts after a UI reload");
    if (inCombat()) return fail("Plugin " + id + " can load after combat");
    const { manifest, modules } = current;
    state.status.value = "loading";
    state.error.value = undefined;
    if (manifest.registered[id] === undefined && manifest.failures[id] === undefined) {
        const loader = api.C_AddOns?.LoadAddOn;
        if (typeof loader !== "function") {
            settle(state, fail("This client cannot load addons on demand"));
            return fail(state.error.value ?? "");
        }
        // WoW reports errors from the plugin's files to its error handler. LoadAddOn itself returns a status.
        manifest.loading = state.manifest.addon;
        const [success, reason] = loader(state.manifest.addon);
        manifest.loading = undefined;
        if (reveal(success) !== true) {
            const failure = fail("Could not load " + state.manifest.addon + ": " + (reveal(reason) ?? "unknown reason"));
            settle(state, failure);
            return failure;
        }
    }
    const result = activate(state, modules, manifest);
    settle(state, result);
    return result;
}

function needsPluginReload(current: PluginHost): boolean {
    for (let i = 0; i < current.manifest.plugins.length; i++) {
        const plugin = current.manifest.plugins[i];
        const state = current.states.get(plugin.id);
        if (state === undefined) continue;
        // A demand plugin can start without a reload, but a loaded one cannot unload.
        const loaded = state.running || state.status.value === "ready" || state.status.value === "error";
        if (loaded ? !state.enabled.value : plugin.load === "startup" && state.enabled.value) return true;
    }
    return false;
}

function setPluginEnabled(id: string, enabled: boolean, reload: SignalRef<boolean>, scope?: "account" | "character"): Result<void> {
    const current = host;
    const state = current?.states.get(id);
    if (current === undefined || state === undefined) return fail("Unknown plugin " + id + ". Declare it in kumi.config.ts.");
    if (state.enabled.value === enabled) return ok(undefined);
    const addons = api.C_AddOns;
    const write = enabled ? addons?.EnableAddOn : addons?.DisableAddOn;
    if (typeof write !== "function") return fail("This client cannot change the addon list");
    const personal = (scope ?? current.manifest.pluginState) === "character";
    const character = personal ? playerName() : undefined;
    if (personal && (character === undefined || character === "")) return fail("Character name is unavailable");
    const written = protect(() => {
        if (character === undefined) write(state.manifest.addon);
        else write(state.manifest.addon, character);
        addons?.SaveAddOns?.();
    });
    if (!written.ok) return written;
    state.enabled.value = enabled;
    if (state.status.value === "off" || state.status.value === "waiting") state.status.value = enabled ? "waiting" : "off";
    reload.value = needsPluginReload(current);
    return ok(undefined);
}

/**
 * The addon's plugins and their state. Use it to build a plugin list:
 * `plugins.list` is reactive, `setEnabled` changes the addon list, and `reload()` applies the change.
 */
export const usePlugins = defineStore("kumi/plugins", () => {
    const reloadRequired = ref(false);
    const list = computed(() => {
        const rows: PluginInfo[] = [];
        const current = host;
        if (current === undefined) return rows;
        for (let index = 0; index < current.manifest.plugins.length; index++) {
            const plugin = current.manifest.plugins[index];
            const state = current.states.get(plugin.id);
            if (state === undefined) continue;
            rows.push({
                id: plugin.id as PluginId, addon: plugin.addon, title: plugin.title, notes: plugin.notes, load: plugin.load,
                enabled: state.enabled.value, status: state.status.value, error: state.error.value,
            });
        }
        return rows;
    });

    /** Load a demand plugin, or return a running plugin's services. Repeated calls return the same services. */
    function load<Id extends PluginId>(this: void, id: Id): Result<PluginServices<Id>> {
        return loadPlugin(id) as Result<PluginServices<Id>>;
    }

    /** Turn a plugin on or off in the addon list. Check `reloadRequired` to offer a reload. */
    function setEnabled(this: void, id: PluginId, enabled: boolean, scope?: "account" | "character"): Result<void> {
        return setPluginEnabled(id, enabled, reloadRequired, scope);
    }

    function status(this: void, id: PluginId): PluginStatus | undefined {
        return host?.states.get(id)?.status.value;
    }

    /** Reload the interface so plugin changes take effect. */
    function reload(this: void): void {
        const ui = api.C_UI;
        if (typeof ui?.Reload === "function") ui.Reload();
        else (api as { ReloadUI?: (this: void) => void }).ReloadUI?.();
    }

    return { list, reloadRequired: readonly(reloadRequired), load, setEnabled, status, reload };
});
