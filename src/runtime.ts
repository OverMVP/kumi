import type { FrameLimits, FrameScheduler } from "./frame-scheduler";
import { Scope, ref, type ComputedEquality, type ReactiveScope, type ReadonlyRef } from "./reactivity";
import { direct, fail, type Failure, type Protect, type Result } from "./result";
import { createRoutine, createScheduler, type Clock, type Job, type RoutineStep, type Scheduler, type SchedulerOptions } from "./scheduler";

const defaultEquals: ComputedEquality = (previous, next) => previous === next;

export interface RuntimeScope extends ReactiveScope {
    /** @internal The owning frame budget for scoped platform integrations. */
    readonly frameJobs: FrameScheduler;
    fork(this: void): RuntimeScope;
    nextTick(this: void, job: Job): void;
    createRoutine(this: void, steps: readonly RoutineStep[]): {
        start(this: void): Result<void>;
        cancel(this: void): void;
    };
}

type Routine = ReturnType<RuntimeScope["createRoutine"]>;

/**
 * A plain scope object with some members replaced. Scope methods are created on first use, so a spread would miss
 * them: copy through this instead.
 */
export function scopeWith(this: void, scope: RuntimeScope, overrides: Partial<RuntimeScope>): RuntimeScope {
    return {
        computed: overrides.computed ?? scope.computed,
        computedResult: overrides.computedResult ?? scope.computedResult,
        watchEffect: overrides.watchEffect ?? scope.watchEffect,
        bindEffect: overrides.bindEffect ?? scope.bindEffect,
        watch: overrides.watch ?? scope.watch,
        onDispose: overrides.onDispose ?? scope.onDispose,
        dispose: overrides.dispose ?? scope.dispose,
        protect: overrides.protect ?? scope.protect,
        isActive: overrides.isActive ?? scope.isActive,
        frameJobs: overrides.frameJobs ?? scope.frameJobs,
        fork: overrides.fork ?? scope.fork,
        nextTick: overrides.nextTick ?? scope.nextTick,
        createRoutine: overrides.createRoutine ?? scope.createRoutine,
    };
}

/** A runtime scope: the reactive scope plus frame work, created lazily like its reactive methods. */
class RuntimeScopeValue extends Scope {
    readonly frameJobs: FrameScheduler;
    boundFork?: RuntimeScope["fork"];
    boundNextTick?: RuntimeScope["nextTick"];
    boundCreateRoutine?: RuntimeScope["createRoutine"];

    constructor(scheduler: Scheduler, equals: ComputedEquality, readonly create: (this: void) => RuntimeScope) {
        super(scheduler, equals);
        this.frameJobs = scheduler.frames;
    }

    get fork(): RuntimeScope["fork"] {
        let bound = this.boundFork;
        if (bound === undefined) {
            bound = () => {
                const child = this.create();
                const linked = this.onDispose(child.dispose);
                if (linked.ok) child.onDispose(linked.value);
                else child.dispose();
                return child;
            };
            this.boundFork = bound;
        }
        return bound;
    }

    get nextTick(): RuntimeScope["nextTick"] {
        let bound = this.boundNextTick;
        if (bound === undefined) {
            bound = (job: Job) => this.scheduler.nextTick(() => { if (!this.disposed) return job(); });
            this.boundNextTick = bound;
        }
        return bound;
    }

    get createRoutine(): RuntimeScope["createRoutine"] {
        let bound = this.boundCreateRoutine;
        if (bound === undefined) {
            bound = (steps: readonly RoutineStep[]): Routine => {
                const routine = createRoutine(this.scheduler, steps);
                this.onDispose(routine.cancel);
                return {
                    start: () => !this.disposed ? routine.start() : fail("The reactive scope has been disposed"),
                    cancel: routine.cancel,
                };
            };
            this.boundCreateRoutine = bound;
        }
        return bound;
    }
}

export function createRuntime(clock: Clock, onError?: (this: void, failure: Failure) => void, protect: Protect = direct,
    options?: SchedulerOptions) {
    const errors = ref<Failure | undefined>(undefined);
    const scheduler = createScheduler(clock, failure => {
        errors.value = failure;
        onError?.(failure);
    }, protect, options);

    function scope(): RuntimeScope {
        return new RuntimeScopeValue(scheduler, options?.computedEquals ?? defaultEquals, scope) as unknown as RuntimeScope;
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
