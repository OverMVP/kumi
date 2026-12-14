import { createFrameScheduler } from "../../src/frame-scheduler";
import { ref } from "../../src/reactivity";
import { createRuntime } from "../../src/runtime";
import { startupFrames } from "../../src/startup";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
function expect(condition: boolean, message: string) { if (!condition) error(message); }

let time = 0;
const nowMs = () => time;
const parent = startupFrames(createFrameScheduler({ nowMs, start: () => () => {} }, { maxJobs: 1 }));
const key = {};
const cancel = () => parent.cancel(key);
const view = createRuntime(() => () => {}, undefined, protect, { driver: {
    nowMs, remainingMs: parent.remainingMs,
    start: () => {
        parent.queue(key, drive, bridge);
        return cancel;
    },
} });
const child = startupFrames(view.frameJobs);
const bridge = { retain: true, startup: child };
function drive() {
    if (parent.painting()) child.paint();
    else child.step();
}

const scope = view.scope();
const signal = ref(0);
let painted = 0;
let ticks = 0;
const visual = { retain: true, startup: true };
const watched = scope.watch(() => signal.value, value => {
    child.queue("layout", () => { painted = value; }, visual);
});
expect(watched.ok, "View watch mounted");
signal.value = 42;
scope.nextTick(() => { ticks++; });
parent.paint();
expect(painted === 42 && ticks === 0, "A nested reactive change reaches layout before nextTick");
expect(!parent.hasPaint() && parent.queued(key) !== undefined, "A nextTick alone does not wake a paint pass");
parent.paint();
expect(ticks === 0, "A second pass preserves nextTick");
expect(parent.step() === 0 && ticks === 1, "The ordinary driver resumes once");

let pulses = 0;
parent.queue("again", () => { pulses++; return true; }, visual);
parent.paint();
expect(pulses === 8 && parent.hasPaint(), "A frozen clock still bounds recurring work");
parent.cancel("again");

parent.queue("slow", () => { time += 301; }, visual);
let childBudget = 0;
child.queue("first layout", () => {
    childBudget = child.remainingMs();
    time += 199;
}, visual);
child.queue("late", () => { painted++; }, visual);
parent.paint();
expect(childBudget === 199, "After 301 ms the view can use the remainder of the shared 500 ms");
expect(painted === 42 && parent.hasPaint(), "The parent deadline leaves remaining work queued");
expect(parent.step() === 0 && painted === 43 && !parent.painting(), "Deferred work resumes on the normal frame");
scope.dispose();
print("startup paint ok");
