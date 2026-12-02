import type { FrameLimits, FrameScheduler } from "./frame-scheduler";
import { createScope, ref, type ReadonlyRef } from "./reactivity";
import { direct, fail, type Failure, type Protect, type Result } from "./result";
import { createRoutine, createScheduler, type Clock, type Job, type RoutineStep, type SchedulerOptions } from "./scheduler";

export interface RuntimeScope extends ReturnType<typeof createScope> {
    /** @internal The owning frame budget for scoped platform integrations. */
    readonly frameJobs: FrameScheduler;
    fork(this: void): RuntimeScope;
    nextTick(this: void, job: Job): void;
    createRoutine(this: void, steps: readonly RoutineStep[]): {
        start(this: void): Result<void>;
        cancel(this: void): void;
    };
}

export function createRuntime(clock: Clock, onError?: (this: void, failure: Failure) => void, protect: Protect = direct,
    options?: SchedulerOptions) {
    const errors = ref<Failure | undefined>(undefined);
    const scheduler = createScheduler(clock, failure => {
        errors.value = failure;
        onError?.(failure);
    }, protect, options);

    function scope(): RuntimeScope {
        const reactive = createScope(scheduler, options?.computedEquals);
        return {
            ...reactive,
            frameJobs: scheduler.frames,
            fork: () => {
                const child = scope();
                const linked = reactive.onDispose(child.dispose);
                if (linked.ok) child.onDispose(linked.value);
                else child.dispose();
                return child;
            },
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

    const limits: FrameLimits = {
        maxJobs: options?.maxJobs, budgetMs: options?.budgetMs, combatBudgetMs: options?.combatBudgetMs, idleWaitMs: options?.idleWaitMs,
    };
    return {
        scope, frameJobs: scheduler.frames, nextTick: scheduler.nextTick, errors: errors as ReadonlyRef<Failure | undefined>,
        /** The frame limits this runtime was created with, for nested runtimes that share its budget. */
        frameLimits: limits,
    };
}

export type Runtime = ReturnType<typeof createRuntime>;
