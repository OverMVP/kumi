import { type FrameDriver, type FrameLimits } from "../src/frame-scheduler";
import type { OwnedRecord } from "../src/owned-collections";
import { createModuleContainer, moduleInput, type ModuleContainer, type ModuleInput, type ModuleReference } from "../src/module";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { fail, formatFailure, ok, type Failure, type Result } from "../src/result";
import { createRuntime, type Runtime, type RuntimeScope, type HostScope } from "../src/runtime";
import { startupFrames } from "../src/startup";
import { clock } from "./clock";
import type { EventApi } from "./contract";
import { createAddonDispatcher, type EventDispatchTiming } from "./event-dispatcher";
import { moduleEvents } from "./module-events";
import { api, reveal } from "./native";
import { protect } from "./protect";
import { secretSafeEquals } from "./secret-ref";
import { savedVariablesStorage, type SavedValue } from "./saved-variables";
import { activateStoreHost } from "../src/store-host";
import { addonManifest } from "./addon-manifest";
import { startPlugins } from "./plugins";
import { installAppUi, type AppTheme } from "./app-ui";

import { frameDriver, frameTiming } from "./frame-timing";

export { frameDriver, frameTiming };

/** The runtime of the addon that resolved a provider. */
export const addonRuntime = moduleInput<Runtime>("kumi/wow/addon-runtime");

export interface AddonContext {
    readonly runtime: Runtime;
    readonly scope: HostScope;
    readonly modules: ModuleContainer;
    readonly events: EventApi;
}

export interface AddonStartOptions {
    readonly onReady?: (this: void, immediate: boolean) => void;
    /** Immediate activation is for hosts that manage their own lifecycle. */
    readonly phase?: "PLAYER_LOGIN" | "immediate";
    readonly modules?: ModuleContainer;
    readonly driver?: FrameDriver;
    /** Observe native deliveries on the addon's default event dispatcher. */
    readonly eventTiming?: EventDispatchTiming;
    readonly prepare?: (this: void, context: AddonContext) => void;
    readonly onError?: (this: void, failure: Failure) => void;
    /**
     * SavedVariables globals for persisted stores that pass no storage. Each store saves under its ID.
     * Defaults to `addon.savedVariables` and `addon.savedVariablesPerCharacter` from kumi.config.ts.
     */
    readonly savedVariables?: { readonly account?: string; readonly character?: string };
    /** Textures, fonts, control skins and breakpoints for every view and window Kumi mounts. */
    readonly theme?: AppTheme;
    /**
     * Frame job and time limits inherited by module views.
     * A reactive flush counts as one job and yields between batches according to the time budget.
     */
    readonly frameLimits?: FrameLimits;
}

export interface AddonStart<Exports extends object> extends AddonContext {
    /** Undefined while waiting for login. Retains the result after activation. */
    readonly activation: ReadonlyRef<Result<Readonly<Exports>> | undefined>;
    readonly dispose: RuntimeScope["dispose"];
}

/** Compose one native runtime and activate the root module at the selected lifecycle phase. */
export function startAddon<Exports extends object>(this: void,
    root: Exclude<ModuleReference<Exports>, ModuleInput<Exports>>, options: AddonStartOptions = {},
): Result<AddonStart<Exports>> {
    const existing = options.modules;
    if (existing !== undefined && existing.resolve(addonRuntime).ok === true) return fail("The module container already has an addon runtime");
    const report = options.onError ?? (failure => api.geterrorhandler()(formatFailure(failure)));
    const runtime = createRuntime(clock, report, protect, {
        ...options.frameLimits as OwnedRecord<FrameLimits> | undefined, driver: options.driver ?? frameDriver, computedEquals: secretSafeEquals,
    });
    const scope = runtime.scope();
    const modules = options.modules ?? createModuleContainer(protect, { forkScope: scope.fork });
    activateStoreHost(modules.stores);
    const manifest = addonManifest();
    const account = options.savedVariables?.account ?? manifest?.savedVariables;
    const character = options.savedVariables?.character ?? manifest?.savedVariablesPerCharacter;
    if (account !== undefined || character !== undefined) {
        modules.stores.storage = (id, defaults, perCharacter) => {
            const global = perCharacter ? character : account;
            return global === undefined ? undefined : savedVariablesStorage({
                global, key: id, defaults: defaults as Record<string, SavedValue>,
            }) as never;
        };
    }
    const registered = modules.resolve(moduleEvents);
    const immediate = options.phase === "immediate" || reveal(api.IsLoggedIn?.()) === true;
    const activation = ref<Result<Readonly<Exports>> | undefined>(undefined);
    function firstPaint(this: void, event: string, initialLogin?: unknown, reloadingUi?: unknown) {
        // A module may first subscribe after login, in time for an ordinary zone transfer.
        if (event === "PLAYER_ENTERING_WORLD" && reveal(initialLogin) !== true && reveal(reloadingUi) !== true) return;
        if (scope.isActive() && activation.value?.ok === true) startupFrames(runtime.frameJobs).paint();
    }
    const events = registered.ok ? registered.value : createAddonDispatcher(undefined, options.eventTiming,
        immediate ? undefined : firstPaint);
    const context = { runtime, scope, modules, events };
    installAppUi(runtime, scope, events, options.theme ?? {});

    function release(failure: Failure): Failure {
        const cleaned = scope.dispose();
        return cleaned.ok ? failure : fail(`${failure.reason}\nAddon cleanup: ${cleaned.reason}`);
    }

    modules.bind(addonRuntime, runtime);
    if (!registered.ok) modules.bind(moduleEvents, events);
    const prepared = protect(() => options.prepare?.(context));
    if (!prepared.ok) return release(prepared);

    function activate(): Result<Readonly<Exports>> {
        const wake = events.on(scope, "PLAYER_REGEN_ENABLED", runtime.frameJobs.combatChanged);
        const result = wake.ok ? modules.resolve(root) : wake;
        const settled = result.ok ? result : release(result);
        if (settled.ok) {
            startPlugins(modules, scope, report);
            if (options.onReady) {
                const ready = protect(() => options.onReady?.(immediate));
                if (!ready.ok) report(ready);
            }
        }
        activation.value = settled;
        return settled;
    }

    if (immediate) {
        const started = activate();
        if (!started.ok) return started;
    } else {
        const waiting = scope.fork();
        const login = events.on(waiting, "PLAYER_LOGIN", () => {
            if (!waiting.isActive()) return;
            const closed = waiting.dispose();
            if (closed.ok) {
                const started = activate();
                if (!started.ok) report(started);
            } else {
                const failure = release(closed);
                activation.value = failure;
                report(failure);
            }
        });
        if (!login.ok) return release(login);
    }
    return ok({ ...context, activation, dispose: scope.dispose });
}
