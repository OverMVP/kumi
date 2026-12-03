import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Frame } from "./frames";
import { isSecret } from "./native";
import { protect } from "./protect";

export interface FrameTicker {
    setActive(this: void, active: boolean): Result<void>;
    dispose(this: void): Result<void>;
}

/** Run on an owned frame's visible updates and remove the native script while inactive. */
export function createFrameTicker(this: void, frame: Frame, scope: RuntimeScope,
    tick: (this: void, frame: Frame, elapsed: number) => void): Result<FrameTicker> {
    let running = false;
    let disposed = false;
    let unlink: (() => void) | undefined;

    function dispatch(this: void, owner: Frame, elapsed: number) {
        if (running) tick(owner, elapsed);
    }

    function setActive(this: void, active: boolean): Result<void> {
        if (active && (disposed || !scope.isActive())) return fail("Frame ticker scope is disposed");
        if (!active && !running) return ok(undefined);
        if (!active) running = false;
        const installed = protect(() => {
            const current = frame.GetScript("OnUpdate");
            if (isSecret(current)) return false;
            if (active) {
                if (current !== undefined && current !== dispatch) return false;
                if (current !== dispatch) frame.SetScript("OnUpdate", dispatch);
            } else if (current === dispatch) frame.SetScript("OnUpdate", undefined);
            return true;
        });
        if (!installed.ok || !installed.value) {
            running = false;
            return installed.ok ? fail("Cannot take ownership of the frame's OnUpdate") : installed;
        }
        running = active;
        return ok(undefined);
    }

    function dispose(this: void): Result<void> {
        const stopped = setActive(false);
        if (!stopped.ok) return stopped;
        disposed = true;
        unlink?.();
        unlink = undefined;
        return stopped;
    }

    const lease = scope.onDispose(dispose);
    if (!lease.ok) return lease;
    unlink = lease.value;
    return ok({ setActive, dispose });
}
