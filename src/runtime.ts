import { createScope } from "./reactivity";
import { createRoutine, createScheduler, type Clock, type Job, type RoutineStep } from "./scheduler";

export function createRuntime(clock: Clock) {
    const scheduler = createScheduler(clock);

    function scope() {
        const reactive = createScope(scheduler);
        return {
            ...reactive,
            nextTick: (job: Job) => scheduler.nextTick(() => { if (reactive.isActive()) job(); }),
            createRoutine: (steps: readonly RoutineStep[]) => {
                const routine = createRoutine(scheduler, steps);
                reactive.onDispose(routine.cancel);
                return {
                    start: () => { if (reactive.isActive()) routine.start(); },
                    cancel: routine.cancel,
                };
            },
        };
    }

    return { scope, nextTick: scheduler.nextTick };
}

export type Runtime = ReturnType<typeof createRuntime>;
export type RuntimeScope = ReturnType<Runtime["scope"]>;
