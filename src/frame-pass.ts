import type { FrameJob, FrameScheduler } from "./frame-scheduler";
import type { OwnedReadonlyArray } from "./owned-collections";
import type { Failure } from "./result";

/** One piece of a pass. It returns a failure to report, or nothing. */
export type FramePassTask = (this: void) => Failure | undefined;

export interface FramePass {
    /** The frame job. Queue it with `scope.frameJobs.queue`: it returns true until the pass is done. */
    readonly run: FrameJob;
    /** Say that the work changed. While a pass is running, one more pass follows it. Queue `run` after calling this. */
    request(this: void): void;
}

/**
 * Cut a long pass into tasks that run across frames. The job runs tasks in order while the frame has budget left,
 * always at least one, and gives the frame back otherwise. A pass over many windows or rows then does not become
 * one long frame. It reports the last failure when the pass ends, as one job over the same tasks would.
 */
export function createFramePass(this: void, frameJobs: Pick<FrameScheduler, "remainingMs">, tasks: readonly FramePassTask[]): FramePass {
    const list = tasks as OwnedReadonlyArray<FramePassTask>;
    let cursor = 0;
    let pending: Failure | undefined;
    let again = false;

    function run(this: void) {
        while (cursor < list.length) {
            const failure = list[cursor]();
            cursor += 1;
            if (failure !== undefined) pending = failure;
            // One task always runs, so the pass moves on even in a frame with no budget left.
            if (cursor < list.length && frameJobs.remainingMs() <= 0) return true;
        }
        cursor = 0;
        if (again) {
            // A request arrived while the pass ran. Read the new state in another pass before reporting.
            again = false;
            return true;
        }
        const result = pending;
        pending = undefined;
        return result;
    }

    return {
        run,
        request: () => {
            if (cursor > 0) again = true;
        },
    };
}
