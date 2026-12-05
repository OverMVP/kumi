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

/** Iterate the public keys of a native frame pool without acquiring or releasing its frames. */
export function visitNativeFramePool(this: void, value: unknown, visit: (this: void, frame: Frame) => Failure | void): Result<void> {
    const walked = protect(() => {
        const found = reveal(value);
        if (typeof found !== "object" || found === null) return;
        const pool = found as FramePool;
        if (typeof reveal(pool.EnumerateActive) !== "function") return;
        const [rawIterator, state, first] = pool.EnumerateActive();
        const iterator = reveal(rawIterator);
        if (typeof iterator !== "function" || isSecret(state) || isSecret(first)) return;
        let previous = first;
        while (true) {
            const [raw] = iterator(state, previous);
            if (!isSecret(raw) && raw === undefined) return;
            previous = raw;
            const frame = reveal(raw) as Frame | undefined;
            if (typeof frame !== "object" || frame === null || typeof reveal(frame.IsForbidden) !== "function"
                || !canAccessRegion(frame) || typeof reveal(frame.IsObjectType) !== "function"
                || reveal(frame.IsObjectType("Frame")) !== true) continue;
            const failure = visit(frame);
            if (failure !== undefined) return failure;
        }
    });
    return walked.ok ? walked.value ?? ok(undefined) : walked;
}
