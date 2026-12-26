export interface Failure {
    readonly ok: false;
    readonly reason: string;
    readonly trace?: string;
}

export interface Success<Value> {
    readonly ok: true;
    readonly value: Value;
}

/** Domain failures carry a typed reason. Only runtime failures need diagnostic traces. */
export type Either<Reason, Value> = Success<Value> | { readonly ok: false; readonly reason: Reason };

export function left<const Reason>(reason: Reason): { readonly ok: false; readonly reason: Reason } {
    return { ok: false, reason };
}

export type Result<Value> = Success<Value> | Failure;

const success = { ok: true, value: undefined } as const;
const successTrue = { ok: true, value: true } as const;
const successFalse = { ok: true, value: false } as const;

/** A success. Results are immutable, so `ok(undefined)`, `ok(true)` and `ok(false)` each share one value. */
export function ok<Value>(value: Value): Success<Value> {
    if (value === undefined) return success as unknown as Success<Value>;
    if (value === true) return successTrue as unknown as Success<Value>;
    if (value === false) return successFalse as unknown as Success<Value>;
    return { ok: true, value };
}

export function fail(reason: string): Failure {
    return { ok: false, reason };
}

/** Format a diagnostic while keeping the reason available separately to callers. */
export function formatFailure(failure: Failure): string {
    return failure.trace === undefined ? failure.reason : failure.reason + "\n" + failure.trace;
}

export type Protect = <Value>(this: void, run: (this: void) => Value) => Result<Value>;

/** For callbacks which already report errors as values. Hosts may inject a protected boundary. */
export function direct<Value>(run: (this: void) => Value): Result<Value> {
    return ok(run());
}

/** @internal Restore setup context even when a standalone runtime has no host error boundary. */
export function protectLocalSetup<T>(this: void, run: (this: void) => T): Result<T> {
    try {
        return ok(run());
    } catch (problem) {
        return fail(String(problem));
    }
}

export function chain<A, B>(next: (this: void, value: A) => Result<B>) {
    return (result: Result<A>): Result<B> => result.ok ? next(result.value) : result;
}

export function map<A, B>(transform: (this: void, value: A) => B) {
    return (result: Result<A>): Result<B> => result.ok ? ok(transform(result.value)) : result;
}

export function fold<A, B, C>(onFailure: (this: void, reason: string) => B, onSuccess: (this: void, value: A) => C) {
    return (result: Result<A>): B | C => result.ok ? onSuccess(result.value) : onFailure(result.reason);
}

type Step<A, B> = (this: void, value: A) => B;

export function pipe<A>(value: A): A;
export function pipe<A, B>(value: A, first: Step<A, B>): B;
export function pipe<A, B, C>(value: A, first: Step<A, B>, second: Step<B, C>): C;
export function pipe<A, B, C, D>(value: A, first: Step<A, B>, second: Step<B, C>, third: Step<C, D>): D;
export function pipe<A, B, C, D, E>(value: A, first: Step<A, B>, second: Step<B, C>, third: Step<C, D>,
    fourth: Step<D, E>): E;
export function pipe<A, B, C, D, E, F>(value: A, first: Step<A, B>, second: Step<B, C>, third: Step<C, D>,
    fourth: Step<D, E>, fifth: Step<E, F>): F;
export function pipe(value: unknown, first?: Step<never, unknown>, second?: Step<never, unknown>,
    third?: Step<never, unknown>, fourth?: Step<never, unknown>, fifth?: Step<never, unknown>): unknown {
    if (first) value = first(value as never);
    if (second) value = second(value as never);
    if (third) value = third(value as never);
    if (fourth) value = fourth(value as never);
    if (fifth) value = fifth(value as never);
    return value;
}
