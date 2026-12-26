import type { Scope } from "./reactivity";
import { boundMethods } from "./scope-ownership";
import { direct, fail, ok, protectLocalSetup, type Failure, type Result } from "./result";
import type { Job } from "./scheduler";

export type ErrorCapture = (this: void, failure: Failure) => false | void;

export interface Boundary {
    readonly handler: ErrorCapture;
    readonly previous?: Boundary;
}

export function registerBoundary(scope: Scope | undefined, handler: ErrorCapture): Result<void> {
    if (scope === undefined || scope.stale < 0) return fail("Error capture requires an active scope");
    const methods = boundMethods(scope);
    methods.boundary = { handler, previous: methods.boundary };
    return ok(undefined);
}

// Only failures walk the chain. An exception in a handler belongs to the next outer boundary.
export function dispatchFailure(scope: Scope | undefined, failure: Failure): Failure | undefined {
    while (scope !== undefined) {
        let boundary = scope.stale < 0 ? undefined : scope.bound?.boundary;
        const protect = scope.protect === direct ? protectLocalSetup : scope.protect;
        while (boundary !== undefined) {
            const handler = boundary.handler;
            const result = protect(() => handler(failure));
            if (!result.ok) failure = result;
            else if (result.value === false) return;
            boundary = boundary.previous;
        }
        scope = scope.parent;
    }
    return failure;
}

export function runScopedJob(scope: Scope, job: Job): void | Failure {
    if (scope.stale < 0) return;
    let owner: Scope | undefined = scope;
    while (owner !== undefined && owner.bound?.boundary === undefined) owner = owner.parent;
    if (owner === undefined && scope.protect !== direct) return job();
    const protect = scope.protect === direct ? protectLocalSetup : scope.protect;
    const result = protect(job);
    const failure = result.ok ? result.value : result;
    if (failure !== undefined) return dispatchFailure(scope, failure);
}
