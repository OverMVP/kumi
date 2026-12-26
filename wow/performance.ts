import { createSharedSource } from "../src/shared-source";
import { watch } from "../src/reactive-scope";
import { ref } from "../src/reactivity";
import { defineStore } from "../state/setup-store";
import { useNow } from "./hooks";
import { api, reveal } from "./native";
import { protect } from "./protect";

function readFps(this: void) {
    const result = protect(() => reveal(api.GetFramerate()));
    return result.ok && typeof result.value === "number" ? Math.round(result.value) : undefined;
}

function readMs(this: void) {
    const result = protect(() => {
        const [, , home, world] = api.GetNetStats();
        return reveal(world) ?? reveal(home);
    });
    return result.ok && typeof result.value === "number" ? Math.round(result.value) : undefined;
}

type Metric = "fps" | "ms";

// useNow gives all visible consumers the same timestamp. Cache missing samples too.
export function createPerformanceSource() {
    return createSharedSource((metric: Metric) => {
        const read = metric === "fps" ? readFps : readMs;
        let last: number | undefined;
        let value: number | undefined;
        return (tick: number) => {
            if (tick !== last) {
                value = read();
                last = tick;
            }
            return value;
        };
    });
}

/** Register once in the root module to share FPS and latency samples across consumers. */
export const usePerformanceSource = defineStore("kumi/performance", () => ({
    sample: createPerformanceSource(),
}));

type Enabled = (this: void) => boolean;

function useReading(metric: Metric, enabled: Enabled): import("../src/reactivity").ReadonlyRef<number | undefined> {
    const sample = usePerformanceSource().sample(metric);
    const tick = useNow(1, enabled);
    const reading = ref<number | undefined>(undefined);
    watch(() => enabled() ? sample(tick.value) : undefined, value => {
        reading.value = value;
    }, { immediate: true });
    return reading;
}

/** Rounded frames per second while enabled, sampled once per second. */
export function useFps(enabled: Enabled) {
    return useReading("fps", enabled);
}

/** World latency in milliseconds, falling back to home when world is unavailable. */
export function useMs(enabled: Enabled) {
    return useReading("ms", enabled);
}
