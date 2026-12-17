import { createRuntime } from "../../src/runtime";
import { createPreparationQueue } from "@kumi/core";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
function check(value: boolean, message: string) { if (!value) error(message); }
let errors = 0;
let time = 0;
const runtime = createRuntime(() => () => {}, () => { errors++; }, protect, {
    driver: { start: () => () => {}, nowMs: () => time },
});
const scope = runtime.scope();
let combat = true;
const queue = createPreparationQueue(scope, { limit: 6, blocked: () => combat });
let first = 0, second = 0;
function register() {
    let count = 0;
    queue.schedule(() => {
        if (count === 0) {
            first++;
            count++;
            return true;
        }
        second++;
    });
}
for (let i = 0; i < 40; i++) register();
function frame() { runtime.frameJobs.step(true); }
frame();
check(first === 0 && queue.pending() === 40, "Combat must retain all registrations");
combat = false;
queue.resume();
frame();
check(first === 6 && second === 0, "Six distinct rows per frame");
combat = true;
frame();
check(second === 0, "Combat blocks continuations");
combat = false;
queue.resume();
frame();
check(first === 6 && second === 6 && queue.pending() === 34, "Resume unfinished rows");
for (let i = 0; i < 14; i++) frame();
check(first === 40 && second === 40 && queue.pending() === 0, "Finish entire roster");
let calls = 0;
function build() { calls++; }
const stale = queue.schedule(build);
stale?.();
queue.schedule(build);
queue.schedule(build);
stale?.();
frame();
check(calls === 1, "Stale cancellation cannot remove a new registration");
queue.schedule(() => { combat = true; });
queue.schedule(build);
frame();
check(calls === 1 && queue.pending() === 1, "Stop at the lock boundary inside a pass");
queue.cancel();
combat = false;
queue.schedule(() => { error("Unavailable frame"); });
queue.schedule(build);
frame();
check(calls === 2 && queue.pending() === 0, "A failed owner cannot block others");
frame(); // scope.report delivers failures through nextTick.
check(errors === 1, "Report the original failure once");
const plates = createPreparationQueue(scope, { prioritizeLive: true });
let order = "";
plates.schedule(() => { order += "S"; }, () => false);
plates.schedule(() => { order += "O"; }, () => true, () => true);
plates.schedule(() => { order += "P"; }, () => true);
frame();
check(order === "P", "Primary before secondary or spare");
frame();
frame();
check(order === "POS", "Complete live work before spare buttons");
let heavy = 0;
function slow() {
    queue.schedule(() => { heavy++; time += 10; });
}
slow();
slow();
runtime.frameJobs.step();
check(heavy === 1 && queue.pending() === 1, "Budget stops the pass before its item limit");
runtime.frameJobs.step();
check(heavy === 2, "Deferred registration must resume in the next frame");
queue.schedule(build);
scope.dispose();
frame();
check(calls === 2 && queue.pending() === 0 && queue.schedule(build) === undefined, "Dispose drops pending work");
print("Preparation queue: 40 members, combat, priority and cleanup OK");
