import { createScope, ref } from "../../src/reactivity";
import { createRoutine, createScheduler, wait, type Clock, type SchedulerOptions } from "../../src/scheduler";
import type { Failure } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { protect } from "../../wow/protect";

export function scheduledScope(clock: Clock, onError?: (this: void, failure: Failure) => void, options?: SchedulerOptions) {
    const scheduler = createScheduler(clock, onError, protect, options);
    return { scheduler, scope: createScope(scheduler), ref, createRoutine, wait };
}

export function scopedRuntime(clock: Clock, options: SchedulerOptions) {
    return createRuntime(clock, undefined, protect, options);
}
