import type { FrameStep } from "../../src/frame-scheduler";
import { fail } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import type { Job } from "../../src/scheduler";
import { createThrottle } from "../../src/throttle";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

let checks = 0;
function check(condition: boolean, message: string) {
    checks++;
    if (!condition) error(message);
}

interface Timer {
    readonly due: number;
    readonly job: Job;
    live: boolean;
}

// Quarter seconds keep the fake clock exact.
let now = 0;
let timers: Timer[] = [];
let pending: FrameStep | undefined;
const failures: string[] = [];
const runtime = createRuntime((seconds, job) => {
    const timer: Timer = { due: now + seconds, job, live: true };
    timers.push(timer);
    return () => { timer.live = false; };
}, failure => { failures.push(failure.reason); }, undefined, {
    driver: {
        start(step) {
            pending = step;
            return () => { if (pending === step) pending = undefined; };
        },
    },
});

function drain() {
    for (let frame = 0; frame < 20 && pending !== undefined; frame++) {
        const run = pending;
        const delay = run();
        if (pending === run && delay === undefined) pending = undefined;
    }
    check(pending === undefined, "The fixture scheduler did not go idle");
}

function advance(seconds: number) {
    now += seconds;
    const due = timers.filter(timer => timer.live && timer.due <= now);
    timers = timers.filter(timer => timer.live && timer.due > now);
    for (const timer of due) timer.job();
    drain();
}

const scope = runtime.scope();
let latest = 0;
const seen: number[] = [];
let again = false;
const throttle = createThrottle(scope, 0.5, () => {
    seen.push(latest);
    if (again) {
        again = false;
        throttle.request();
    }
});

// A burst within one frame, such as a client's paired events, runs once.
latest = 1;
throttle.request();
throttle.request();
throttle.request();
check(seen.length === 0, "The first run waited for the current reactive work");
drain();
check(seen.length === 1 && seen[0] === 1, "A burst ran more than once: " + seen.join(","));
advance(0.5);
check(seen.length === 1, "An interval without requests ran the job again");

// After a quiet interval the next request runs at once.
latest = 2;
throttle.request();
drain();
check(seen.length === 2 && seen[1] === 2, "A request after a quiet interval waited");

// Requests within the interval share one run at its end, with the latest state.
advance(0.25);
latest = 3;
throttle.request();
throttle.request();
drain();
check(seen.length === 2, "A request within the interval ran early");
latest = 4;
advance(0.25);
check(seen.length === 3 && seen[2] === 4, "The interval end did not run the latest state: " + seen.join(","));

// The run at the end of an interval opens the next one.
advance(0.25);
latest = 5;
throttle.request();
drain();
check(seen.length === 3, "The trailing run did not open a new interval");
advance(0.25);
check(seen.length === 4 && seen[3] === 5, "The second interval did not run its request");
advance(0.5);
check(seen.length === 4, "A closed interval ran without a request");

// Cancel drops the pending run and closes the interval.
throttle.request();
drain();
advance(0.25);
throttle.request();
throttle.cancel();
advance(1);
check(seen.length === 5, "Cancel left a pending run");
throttle.request();
drain();
check(seen.length === 6, "A request after cancel waited for the old interval");

// Cancel also drops a run queued for the current reactive work.
advance(1);
throttle.request();
throttle.cancel();
drain();
check(seen.length === 6, "Cancel left a queued run");
throttle.request();
throttle.cancel();
scope.nextTick(() => { latest = 6; });
throttle.request();
drain();
check(seen.length === 7 && seen[6] === 6, "The cancelled callback ran ahead of the replacement request's reactive work");

// A request from the job itself is pending for the next interval end.
advance(1);
again = true;
throttle.request();
drain();
check(seen.length === 8, "The job did not run");
advance(0.25);
check(seen.length === 8, "A request from the job ran early");
advance(0.25);
check(seen.length === 9, "A request from the job was lost");

// A failed job is reported through the runtime.
advance(1);
const failing = createThrottle(scope, 0.5, () => fail("throttled job failed"));
failing.request();
drain();
check(failures.length === 1 && failures[0] === "throttled job failed", "The job failure was not reported: " + failures.join(","));

// Disposing the scope cancels the pending run and ignores later requests.
advance(1);
throttle.request();
drain();
advance(0.25);
throttle.request();
check(scope.dispose().ok, "The scope did not dispose");
advance(1);
throttle.request();
drain();
check(seen.length === 10, "A disposed throttle ran: " + seen.join(","));

print("throttle: " + String(checks) + " checks passed");
