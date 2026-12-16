import type { FrameBudget, FrameLimits, FrameScheduler } from "./frame-scheduler";
import type { SchedulingPolicy } from "./scheduling";
import { Scope, adoptChild, boundMethods, ref, type ReactiveScope, type ReadonlyRef } from "./reactivity";
import { direct, fail, type Failure, type Protect, type Result } from "./result";
import { createRoutine, createScheduler, type Clock, type Job, type RoutineStep, type SchedulerOptions } from "./scheduler";

export interface RuntimeScope extends ReactiveScope {
    /** Assigned at scope creation by the owning module or store. */
    scheduling?: SchedulingPolicy;
    /** Observe the remaining budget without driving or advancing the host. */
    readonly frameJobs: FrameBudget;
    fork(this: void): RuntimeScope;
    /** Run after pending reactive work. Use a stable label to identify this callback in frame traces. */
    nextTick(this: void, job: Job, label?: string): void;
    /**
     * Report a failed result through the runtime on the next tick, and do nothing for a success or `undefined`.
     * It is the same as `if (!result.ok) scope.nextTick(() => result)`: the failure reaches the runtime's error
     * channel after the current reactive work, and is dropped if the scope is disposed before then.
     */
    report(this: void, result: Result<unknown> | undefined): void;
    createRoutine(this: void, steps: readonly RoutineStep[]): {
        start(this: void): Result<void>;
        cancel(this: void): void;
    };
}

export interface HostScope extends RuntimeScope {
    readonly frameJobs: FrameScheduler;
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
        scheduling: overrides.scheduling ?? scope.scheduling,
        fork: overrides.fork ?? scope.fork,
        nextTick: overrides.nextTick ?? scope.nextTick,
        report: overrides.report ?? scope.report,
        createRoutine: overrides.createRoutine ?? scope.createRoutine,
    };
}

/** A runtime scope: the reactive scope plus frame work, created lazily like its reactive methods. */
class RuntimeScopeValue extends Scope {
    scheduling?: SchedulingPolicy;
    get frameJobs(): FrameScheduler {
        return this.scheduler.frames;
    }

    get fork(): RuntimeScope["fork"] {
        const bound = boundMethods(this);
        let method = bound.fork as RuntimeScope["fork"] | undefined;
        if (method === undefined) {
            // The parent owns the child directly: no cleanup callbacks or removal functions link the two.
            method = () => {
                const child = new RuntimeScopeValue(this.scheduler);
                if (this.scheduling !== undefined) child.scheduling = this.scheduling;
                return adoptChild(this, child) as unknown as RuntimeScope;
            };
            bound.fork = method;
        }
        return method;
    }

    get nextTick(): RuntimeScope["nextTick"] {
        const bound = boundMethods(this);
        let method = bound.nextTick as RuntimeScope["nextTick"] | undefined;
        if (method === undefined) {
            method = (job: Job, label?: string) => this.scheduler.nextTick(() => { if (this.stale >= 0) return job(); }, label);
            bound.nextTick = method;
        }
        return method;
    }

    get report(): RuntimeScope["report"] {
        const bound = boundMethods(this);
        let method = bound.report as RuntimeScope["report"] | undefined;
        if (method === undefined) {
            method = (result: Result<unknown> | undefined) => {
                if (result !== undefined && !result.ok) this.nextTick(() => result);
            };
            bound.report = method;
        }
        return method;
    }

    get createRoutine(): RuntimeScope["createRoutine"] {
        const bound = boundMethods(this);
        let method = bound.createRoutine as RuntimeScope["createRoutine"] | undefined;
        if (method === undefined) {
            method = (steps: readonly RoutineStep[]): Routine => {
                const routine = createRoutine(this.scheduler, steps);
                this.onDispose(routine.cancel);
                return {
                    start: () => this.stale >= 0 ? routine.start() : fail("The reactive scope has been disposed"),
                    cancel: routine.cancel,
                };
            };
            bound.createRoutine = method;
        }
        return method;
    }
}

export function createRuntime(clock: Clock, onError?: (this: void, failure: Failure) => void, protect: Protect = direct,
    options?: SchedulerOptions) {
    const errors = ref<Failure | undefined>(undefined);
    const scheduler = createScheduler(clock, failure => {
        errors.value = failure;
        onError?.(failure);
    }, protect, options);

    function scope(): HostScope {
        const root = new RuntimeScopeValue(scheduler);
        if (options?.scheduling !== undefined) root.scheduling = options.scheduling;
        return root as unknown as HostScope;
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
