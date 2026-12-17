import { createFrameJob, type FrameJob, type FrameJobOptions, type ScopedFrameJob } from "./frame-scheduler";
import { currentScope } from "./reactive-scope";
import type { Job } from "./scheduler";
import type { RuntimeScope } from "./runtime";

type JobOptions = Pick<FrameJobOptions, "label" | "lane" | "warmup" | "work">;

/** Register once during setup. Repeated schedule calls share one entry until the callback runs. */
export function useFrameJob(this: void, run: FrameJob, options?: JobOptions): ScopedFrameJob {
    const owner = currentScope();
    if (owner === undefined) throw new Error("useFrameJob requires an active lifetime");
    const result = createFrameJob(owner, run, options);
    if (!result.ok) throw new Error(result.reason);
    return result.value;
}

/** For adapters with an explicit lifetime and a synchronous fallback when unmounted. */
export function bindFrameJob(this: void, owner: RuntimeScope | undefined, run: FrameJob, options?: JobOptions) {
    if (owner === undefined) return;
    const job = createFrameJob(owner, run, options);
    if (job.ok) return job.value;
    owner.report(job);
}

/** Collapse synchronous requests into one run after pending reactions, without delaying a frame. */
export function useNextTick(this: void, run: Job, label?: string, owner = currentScope()) {
    if (owner === undefined) throw new Error("useNextTick requires an active lifetime");
    let pending = false;
    function flush(this: void) {
        pending = false;
        return run();
    }
    return () => {
        if (pending) return;
        pending = true;
        owner!.nextTick(flush, label);
    };
}
