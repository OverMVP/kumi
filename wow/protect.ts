import { fail, ok, type Result } from "../src/result";
import type { LuaMultiReturn } from "@kumi/wow-generated";

declare function pcall<T>(this: void, run: (this: void) => T): LuaMultiReturn<[boolean, T | unknown]>;

export function protect<T>(run: (this: void) => T): Result<T> {
    const [success, value] = pcall(run);
    return success ? ok(value as T) : fail(String(value));
}
