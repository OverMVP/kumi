import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import type { Result } from "../src/result";
import type { Cancel } from "../src/scheduler";
import type { RuntimeScope } from "../src/runtime";
import type { Frame } from "./frames";
import { hookScript } from "./native-hooks";
import { api, reveal } from "./native";
import { protect } from "./protect";

declare function collectgarbage(this: void, option: "count"): number;

/** One addon's CPU for a frame, in milliseconds, as the client profiler reports it. */
export interface AddonFrameCost {
    readonly name: string;
    readonly ms: number;
}

/** The client's rolling per-frame CPU for an addon and its plugin files. */
export interface LiveAddonCpu {
    readonly total: number;
    readonly core: number;
    readonly plugins: OwnedReadonlyArray<AddonFrameCost>;
}

/** The client profiler's CPU for the application, all addons, one addon with its plugins and the costliest addons. */
export interface ClientFrameCost {
    readonly applicationMs: number;
    readonly addonsMs: number;
    readonly kumiMs: number;
    readonly top: OwnedReadonlyArray<AddonFrameCost>;
}

/** The client's precise clock in milliseconds. Use it to time work that a frame budget does not cover. */
export function readPreciseTimeMs(this: void): number {
    return api.GetTimePreciseSec() * 1000;
}

/** The server clock in seconds, for stamping a recording. */
export function readServerClockSeconds(this: void): number {
    return api.GetServerTime();
}

/** The Lua heap in KiB without a collection. Reading it per frame tells the collector's pauses from work. */
export function readLuaHeapKib(this: void): number {
    return collectgarbage("count");
}

/** Call `sample` with each frame's duration in milliseconds, from the frame's `OnUpdate`. */
export function observeFrameDurations(this: void, frame: Frame, scope: RuntimeScope,
    sample: (this: void, frameMs: number) => void): Result<Cancel> {
    return hookScript(frame, "OnUpdate", (_frame, elapsed) => {
        const seconds = reveal(elapsed);
        if (typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0) sample(seconds * 1000);
    }, scope);
}

/**
 * The client profiler's CPU for the application, all addons, the named addon with its plugins and the costliest addons:
 * the last frame, or the rolling average. It reads nothing while the profiler is off.
 */
export function readClientFrameCosts(this: void, addon: string, plugins: OwnedReadonlyArray<string>, average = false): ClientFrameCost | undefined {
    const profiler = api.C_AddOnProfiler;
    const metrics = api.Enum?.AddOnProfilerMetric;
    const metric = average ? metrics?.RecentAverageTime : metrics?.LastTime;
    if (profiler === undefined || metric === undefined) return;
    const result = protect(() => {
        if (reveal(profiler.IsEnabled?.()) !== true) return;
        const applicationMs = reveal(profiler.GetApplicationMetric(metric));
        const addonsMs = reveal(profiler.GetOverallMetric(metric));
        const coreMs = reveal(profiler.GetAddOnMetric(addon, metric));
        if (applicationMs === undefined || addonsMs === undefined || coreMs === undefined) return;
        let kumiMs = coreMs;
        for (const plugin of plugins) {
            const measured = protect(() => reveal(profiler.GetAddOnMetric(plugin, metric)));
            if (measured.ok) kumiMs += measured.value ?? 0;
        }
        const top = ownedArray<AddonFrameCost>();
        const listed = reveal(profiler.GetTopKAddOnsForMetric(metric, 5));
        // The client returns a plain sequence, so it counts as an owned array.
        const entries = listed as OwnedReadonlyArray<NonNullable<typeof listed>[number]> | undefined;
        if (entries === undefined) return { applicationMs, addonsMs, kumiMs, top };
        for (let index = 0; index < entries.length; index++) {
            const entry = reveal(entries[index]);
            if (entry === undefined) continue;
            const name = reveal(entry.addOnName);
            const ms = reveal(entry.metricValue);
            if (name !== undefined && ms !== undefined) top.push({ name, ms });
        }
        return { applicationMs, addonsMs, kumiMs, top };
    });
    return result.ok ? result.value : undefined;
}

/** The client's rolling per-frame CPU for the named addon and each of its plugin files, costliest plugin first. */
export function readLiveAddonCpu(this: void, addon: string, plugins: OwnedReadonlyArray<string>): LiveAddonCpu | undefined {
    const profiler = api.C_AddOnProfiler;
    const metric = api.Enum?.AddOnProfilerMetric?.RecentAverageTime;
    if (profiler === undefined || metric === undefined) return;
    const result = protect(() => {
        if (reveal(profiler.IsEnabled?.()) !== true) return;
        const core = reveal(profiler.GetAddOnMetric(addon, metric));
        if (core === undefined) return;
        const costs = ownedArray<AddonFrameCost>();
        let total = core;
        for (const name of plugins) {
            const sample = protect(() => reveal(profiler.GetAddOnMetric(name, metric)));
            if (!sample.ok || sample.value === undefined) continue;
            const ms = sample.value;
            costs.push({ name, ms });
            total += ms;
        }
        costs.sort((left, right) => right.ms - left.ms);
        return { total, core, plugins: costs };
    });
    return result.ok ? result.value : undefined;
}
