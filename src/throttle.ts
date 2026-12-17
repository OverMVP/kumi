import type { RuntimeScope } from "./runtime";
import { wait, type Job } from "./scheduler";

export interface Throttle {
    /** Ask for a run. Requests made before a queued run starts share that run. */
    request(this: void): void;
    /** Drop the queued or pending run and close the current interval. */
    cancel(this: void): void;
}

/**
 * Run `job` at most once per interval of `seconds`. The first request runs it after the current reactive work and
 * opens the interval. Requests during the interval queue another run when the interval ends.
 * Disposing the scope cancels the throttle.
 */
export function createThrottle(this: void, scope: RuntimeScope, seconds: number, job: Job): Throttle {
    let queued = false;
    let open = false;
    let pending = false;
    let generation = 0;
    const interval = scope.createRoutine([wait(seconds), close]);

    function queue(this: void) {
        queued = true;
        const requested = generation;
        scope.nextTick(() => run(requested), "Next tick / throttle");
    }

    function close(this: void) {
        open = false;
        if (!pending) return;
        pending = false;
        queue();
    }

    function run(this: void, requested: number) {
        if (!queued || requested !== generation) return;
        queued = false;
        if (!scope.isActive()) return;
        pending = false;
        const started = interval.start();
        if (!started.ok) return started;
        open = true;
        return job();
    }

    return {
        request: () => {
            if (queued || !scope.isActive()) return;
            if (open) pending = true;
            else queue();
        },
        cancel: () => {
            generation++;
            queued = false;
            pending = false;
            open = false;
            interval.cancel();
        },
    };
}
