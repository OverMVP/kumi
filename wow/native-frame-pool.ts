import type { LuaMultiReturn } from "@kumi/wow-generated";
import { ok, type Failure, type Result } from "../src/result";
import { canAccessRegion } from "./frame-access";
import type { Frame } from "./frames";
import { isSecret, reveal } from "./native";
import { protect } from "./protect";

type FrameIterator = (this: void, state: unknown, previous: unknown) => LuaMultiReturn<[frame: unknown]>;
interface FramePool {
    EnumerateActive(this: FramePool): LuaMultiReturn<[iterator: FrameIterator, state: unknown, previous: unknown]>;
}

type VisitFrame = (this: void, frame: Frame) => Failure | void;

/** Iterate the active native frames. Require completeness when a skipped frame would make the result unsafe to use. */
export function visitNativeFramePool(this: void, value: unknown, visit: VisitFrame): Result<void>;
export function visitNativeFramePool(this: void, value: unknown, visit: VisitFrame, requireComplete: true): Result<boolean>;
export function visitNativeFramePool(this: void, value: unknown, visit: VisitFrame, requireComplete = false): Result<boolean | void> {
    const walked = protect(() => {
        const found = reveal(value);
        if (typeof found !== "object" || found === null) return ok(false);
        const pool = found as FramePool;
        if (typeof reveal(pool.EnumerateActive) !== "function") return ok(false);
        const [rawIterator, state, first] = pool.EnumerateActive();
        const iterator = reveal(rawIterator);
        if (typeof iterator !== "function" || isSecret(state) || isSecret(first)) return ok(false);
        let previous = first;
        while (true) {
            const [raw] = iterator(state, previous);
            if (!isSecret(raw) && raw === undefined) return ok(true);
            previous = raw;
            const frame = reveal(raw) as Frame | undefined;
            if (typeof frame !== "object" || frame === null || typeof reveal(frame.IsForbidden) !== "function"
                || !canAccessRegion(frame) || typeof reveal(frame.IsObjectType) !== "function"
                || reveal(frame.IsObjectType("Frame")) !== true) {
                if (requireComplete) return ok(false);
                continue;
            }
            const failure = visit(frame);
            if (failure !== undefined) return failure;
        }
    });
    if (!walked.ok) return walked;
    if (!walked.value.ok || requireComplete) return walked.value;
    return ok(undefined);
}
