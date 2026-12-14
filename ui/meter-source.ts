import type { StatusBarValue } from "../src/elements";
import { ref, type ReadonlyRef } from "../src/reactivity";

/** Live view. Read fields inside the effect that consumes them. */
export interface MeterReading {
    readonly value: StatusBarValue;
    readonly max: StatusBarValue;
    readonly color?: string;
}

class LiveReading implements MeterReading {
    readonly amount = ref<StatusBarValue>(0);
    readonly limit = ref<StatusBarValue>(1);
    readonly tint = ref<string | undefined>(undefined);

    get value(): StatusBarValue {
        return this.amount.value;
    }
    get max(): StatusBarValue {
        return this.limit.value;
    }
    get color(): string | undefined {
        return this.tint.value;
    }
}
export interface MeterSource {
    readonly reading: ReadonlyRef<MeterReading | undefined>;
    set(this: void, value: StatusBarValue, max: StatusBarValue, color?: string): void;
    setValue(this: void, value: StatusBarValue): void;
    clear(this: void): void;
}

/** One live reading per bar. Visibility subscribers only observe set/clear transitions. */
export function createMeterSource(): MeterSource {
    const live = new LiveReading();
    const reading = ref<MeterReading | undefined>(undefined);
    function set(this: void, value: StatusBarValue, max: StatusBarValue, color?: string) {
        live.limit.value = max;
        live.tint.value = color;
        live.amount.value = value;
        reading.value = live;
    }
    function setValue(this: void, value: StatusBarValue) {
        if (reading.value !== undefined) live.amount.value = value;
    }
    function clear(this: void) {
        if (reading.value === undefined) return;
        reading.value = undefined;
        live.amount.value = 0;
        live.limit.value = 1;
        live.tint.value = undefined;
    }
    return { reading, set, setValue, clear };
}
