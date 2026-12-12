import { createFramePass, type FramePassTask } from "../../src/frame-pass";
import { fail } from "../../src/result";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

// A frame with room for `room` tasks. A slice starts again with the full room.
let room = 2;
let used = 0;
const frame = { remainingMs: () => (used < room ? 1 : 0) };
const log: number[] = [];

function task(id: number, failure?: string): FramePassTask {
    return () => {
        used += 1;
        log.push(id);
        if (failure !== undefined) return fail(failure);
    };
}

function slice(run: () => unknown) {
    used = 0;
    return run();
}

// Tasks run in order, as many as the frame has room for, and the job continues until the pass is done.
let pass = createFramePass(frame, [task(1), task(2), task(3), task(4), task(5)]);
check(slice(pass.run) === true && log.join() === "1,2", "The first slice runs the tasks that fit");
check(slice(pass.run) === true && log.join() === "1,2,3,4", "The next slice goes on where the last one stopped");
check(slice(pass.run) === undefined && log.join() === "1,2,3,4,5", "The last slice ends the pass with no failure");
check(slice(pass.run) === true || log.length > 5, "A finished pass starts over from its first task");

// One task always runs, even when the frame has no room left.
room = 0;
log.length = 0;
pass = createFramePass(frame, [task(1), task(2), task(3)]);
check(slice(pass.run) === true && log.join() === "1", "A frame with no room still moves one task");
check(slice(pass.run) === true && log.join() === "1,2", "The pass advances one task at a time");
check(slice(pass.run) === undefined && log.join() === "1,2,3", "The pass ends after its last task");

// The last failure is reported when the pass ends, and the next pass starts clean.
room = 1;
log.length = 0;
pass = createFramePass(frame, [task(1, "first"), task(2), task(3, "second"), task(4)]);
let result: unknown = true;
while (result === true) result = slice(pass.run);
check(typeof result === "object" && result !== null && "reason" in result && result.reason === "second", "The last failure of the pass is reported");
log.length = 0;
const clean = createFramePass(frame, [task(1), task(2)]);
result = true;
while (result === true) result = slice(clean.run);
check(result === undefined, "A pass without failures reports none");

// A request while a pass runs adds one more pass after it. A request while idle adds none.
room = 2;
log.length = 0;
pass = createFramePass(frame, [task(1), task(2), task(3), task(4)]);
pass.request();
check(slice(pass.run) === true && log.join() === "1,2", "A request before the pass starts changes nothing");
pass.request();
check(slice(pass.run) === true && log.join() === "1,2,3,4", "The pass runs to its end");
check(slice(pass.run) === true && log.join() === "1,2,3,4,1,2", "A request during the pass starts one more pass");
check(slice(pass.run) === undefined && log.join() === "1,2,3,4,1,2,3,4", "The extra pass runs once and ends");

// An empty pass ends at once.
check(createFramePass(frame, []).run() === undefined, "An empty pass has nothing to do");

print("frame-pass checks passed");
