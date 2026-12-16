import type { FrameTiming } from "../src/frame-scheduler";
import { frameDriver } from "./frame-timing";
import { readPreciseTimeMs } from "./profiler";
import type { Features, ModuleInput, ModuleReference } from "../src/module";
import type { ReadonlyRef } from "../src/reactivity";
import { ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { EventApi } from "./contract";
import { startAddon as startHost, type AddonStartOptions as HostOptions } from "./start-addon";

export interface AddonContext {
    readonly features: Features;
    readonly scope: RuntimeScope;
    readonly events: EventApi;
}

export interface AddonStartOptions extends Pick<HostOptions, "theme" | "savedVariables" | "frameLimits" | "onError"> {
    /** Development entry only. Pass devTrace to instrument startup and frame work. */
    readonly diagnostics?: {
        readonly timing?: Pick<FrameTiming, "onJob" | "measure">;
        readonly eventTiming?: HostOptions["eventTiming"];
    };
    /** Configure the theme and event handlers before the first view mounts. */
    readonly prepare?: (this: void, context: AddonContext) => void;
    /** Called after the root and startup plugins activate. */
    readonly onReady?: (this: void, context: AddonContext, phase: "login" | "immediate") => void;
}

export interface AddonStart<Exports extends object> {
    readonly activation: ReadonlyRef<Result<Readonly<Exports>> | undefined>;
}

/** Start the addon. Kumi owns the runtime, dispatcher and root lifetime. */
export function startAddon<Exports extends object>(this: void,
    root: Exclude<ModuleReference<Exports>, ModuleInput<Exports>>, options: AddonStartOptions = {},
): Result<AddonStart<Exports>> {
    let context: AddonContext | undefined;
    const timing = options.diagnostics?.timing;
    const started = startHost(root, {
        theme: options.theme, savedVariables: options.savedVariables, frameLimits: options.frameLimits,
        onError: options.onError, eventTiming: options.diagnostics?.eventTiming,
        driver: timing === undefined ? undefined : {
            start: frameDriver.start, nowMs: readPreciseTimeMs, inCombat: frameDriver.inCombat,
            remainingMs: frameDriver.remainingMs, diagnostics: timing,
        },
        prepare: options.prepare === undefined && options.onReady === undefined ? undefined : host => {
            const { resolve, setFeatureEnabled } = host.modules;
            context = { scope: host.scope.fork(), events: host.events, features: { resolve, setFeatureEnabled } };
            options.prepare?.(context);
        },
        onReady: options.onReady === undefined ? undefined : immediate => {
            if (context !== undefined && context.scope.isActive()) options.onReady?.(context, immediate ? "immediate" : "login");
        },
    });
    if (!started.ok) return started;
    return ok({ activation: started.value.activation });
}
