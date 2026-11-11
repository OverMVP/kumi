import { createScope, ref, type ReadonlyRef } from "./reactivity";
import { fail, type Failure } from "./result";
import { createRoutine, createScheduler, type Clock, type Job, type RoutineStep } from "./scheduler";

export function createRuntime(clock: Clock, onError?: (this: void, failure: Failure) => void) {
    const errors = ref<Failure | undefined>(undefined);
    const scheduler = createScheduler(clock, failure => {
        errors.value = failure;
        onError?.(failure);
    });

    function scope() {
        const reactive = createScope(scheduler);
        return {
            ...reactive,
            nextTick: (job: Job) => scheduler.nextTick(() => { if (reactive.isActive()) return job(); }),
            createRoutine: (steps: readonly RoutineStep[]) => {
                const routine = createRoutine(scheduler, steps);
                reactive.onDispose(routine.cancel);
                return {
                    start: () => reactive.isActive() ? routine.start() : fail("The reactive scope has been disposed"),
                    cancel: routine.cancel,
                };
            },
        };
    }

    return { scope, nextTick: scheduler.nextTick, errors: errors as ReadonlyRef<Failure | undefined> };
}

export type Runtime = ReturnType<typeof createRuntime>;
export type RuntimeScope = ReturnType<Runtime["scope"]>;
