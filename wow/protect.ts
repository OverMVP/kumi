import { fail, ok, type Result } from "../src/result";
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

/** Preserve native multiple returns and leave error objects opaque. */
export const protectNative = pcall;

export function protect<T>(run: (this: void) => T): Result<T> {
    const [success, value] = protectNative(run);
    return success ? ok(value) : fail(String(value));
}
