import { ok, type Failure, type Result } from "../src/result";
import { rawField } from "./lua-table";
import { api, isSecret } from "./native";
import type { LuaMultiReturn } from "@kumi/wow-generated";

type ProtectedNative<Values extends unknown[]> = LuaMultiReturn<
    [success: true, ...values: Values] | [success: false, error: unknown]
>;

declare function pcall<Receiver extends object, Args extends unknown[], Values extends unknown[]>(
    this: void, run: (this: Receiver, ...args: Args) => LuaMultiReturn<Values>, receiver: Receiver, ...args: Args
): ProtectedNative<Values>;
declare function pcall<Args extends unknown[], Value>(
    this: void, run: (this: void, ...args: Args) => Value, ...args: Args
): ProtectedNative<[Value]>;
declare function pcall<Receiver extends object, Args extends unknown[], Value>(
    this: void, run: (this: Receiver, ...args: Args) => Value, receiver: Receiver, ...args: Args
): ProtectedNative<[Value]>;

declare function xpcall<Value>(
    this: void, run: (this: void) => Value, onError: (this: void, error: unknown) => Failure
): LuaMultiReturn<[success: true, value: Value] | [success: false, error: Failure]>;

/** Preserve native multiple returns and leave error objects opaque. */
export const protectNative = pcall;

/** @internal Avoid wrapping an existing Result in another success table. */
export function protectResult<Args extends unknown[], Value>(this: void, run: (this: void, ...args: Args) => Result<Value>,
    ...args: Args): Result<Value> {
    const [success, result] = protectNative(run, ...args);
    if (!success) return captureFailure(result);
    return result;
}

/** @internal Checked writes with a stable function and no per-call closure or success table. */
export function protectWrite<Args extends unknown[]>(this: void, write: (this: void, ...args: Args) => void, ...args: Args): Result<void> {
    const [success, problem] = protectNative(write, ...args);
    return success ? ok(undefined) : captureFailure(problem);
}

type DebugStack = (this: void, skip: number, top: number, bottom: number) => string;
type Traceback = (this: void, prefix: string, level: number) => string;

function readTrace(this: void): string | undefined {
    const stack = rawField<DebugStack>(api, "debugstack");
    const trace = stack === undefined
        ? rawField<Traceback>(rawField(api, "debug"), "traceback")?.("", 3)
        : stack(3, 24, 8);
    return isSecret(trace) || trace === "" ? undefined : trace;
}

// xpcall invokes the handler while the throwing callback's stack is still available.
function captureFailure(this: void, error: unknown): Failure {
    const [described, reason] = protectNative(() => isSecret(error) ? "Protected WoW error" : String(error));
    const [captured, trace] = protectNative(readTrace);
    return { ok: false, reason: described ? reason : "WoW callback failed", trace: captured ? trace : undefined };
}

export function protect<T>(run: (this: void) => T): Result<T> {
    const [success, value] = xpcall(run, captureFailure);
    if (!success) return value;
    // The portable success factory compares scalar values to reuse common results.
    return isSecret(value) ? { ok: true, value } : ok(value);
}
