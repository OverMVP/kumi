import { createFrameJob, createFrameScheduler } from "../../src/frame-scheduler";
import { ref } from "../../src/reactivity";
import { createRuntime } from "../../src/runtime";
import { startupFrames } from "../../src/startup";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
function expect(condition: boolean, message: string) {
    if (!condition) error(message);
}

let time = 0;
const nowMs = () => time;
const parent = startupFrames(createFrameScheduler({ nowMs, start: () => () => {} }, { maxJobs: 1 }));
const key = {};
const cancel = () => parent.cancel(key);
let subscriberTime = 0;
const view = createRuntime(() => () => {}, undefined, protect, {
    driver: {
        batchHost: parent,
        onJob: (label, ms) => {
            if (label === "Relative unit poll") subscriberTime += ms;
        },
        nowMs,
        remainingMs: parent.remainingMs,
        start: () => {
            parent.queue(key, drive, bridge);
            return cancel;
        },
    },
});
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
const watched = scope.watch(
    () => signal.value,
    (value) => {
        time += 2;
        child.queue(
            "layout",
            () => {
                painted = value;
            },
            visual,
        );
    },
    { label: "Relative unit poll" },
);
expect(watched.ok, "View watch mounted");
let preparedAfterPaint = false;
const warm = createFrameJob(
    scope,
    () => {
        preparedAfterPaint = painted === 42;
    },
    { warmup: true },
);
if (!warm.ok) error(warm.reason);
warm.value.schedule();
signal.value = 42;
scope.nextTick(() => {
    ticks++;
});
parent.paint();
expect(subscriberTime === 2, "Nested watcher time is attributed to its own label");
expect(preparedAfterPaint, "Host grants warmup only after visible layout, even for an earlier request");
expect(painted === 42 && ticks === 0, "A nested reactive change reaches layout before nextTick");
expect(!parent.hasPaint() && parent.queued(key) !== undefined, "A nextTick alone does not wake a paint pass");
parent.paint();
expect(ticks === 0, "A second pass preserves nextTick");
expect(parent.step() === 0 && ticks === 1, "The ordinary driver resumes once");

let pulses = 0;
parent.queue(
    "again",
    () => {
        pulses++;
        return true;
    },
    visual,
);
parent.paint();
expect(pulses === 8 && parent.hasPaint(), "A frozen clock still bounds recurring work");
parent.cancel("again");

parent.queue(
    "slow",
    () => {
        time += 301;
    },
    visual,
);
let childBudget = 0;
child.queue(
    "first layout",
    () => {
        childBudget = child.remainingMs();
        time += 199;
    },
    visual,
);
child.queue(
    "late",
    () => {
        painted++;
    },
    visual,
);
parent.paint();
expect(childBudget === 199, "After 301 ms the view can use the remainder of the shared 500 ms");
expect(painted === 42 && parent.hasPaint(), "The parent deadline leaves remaining work queued");
expect(parent.step() === 0 && painted === 43 && !parent.painting(), "Deferred work resumes on the normal frame");
scope.dispose();
let fighting = true;
const pool = startupFrames(createFrameScheduler({ nowMs, inCombat: () => fighting, start: () => () => {} }));
let built = 0;
let mounted = 0;
let idle = 0;
pool.queue(
    "archive",
    () => {
        idle++;
    },
    { lane: "idle", retain: true },
);
pool.queue(
    "build",
    () => {
        expect(mounted === built, "Mount previous slot before preparing another one");
        built++;
        time += 20;
        pool.queue(
            "mount",
            () => {
                mounted++;
            },
            visual,
        );
        return built < 29;
    },
    { lane: "idle", retain: true, warmup: true },
);
pool.paint();
expect(built === 0 && !pool.hasPaint(), "Combat reload leaves preparation in the ordinary queue");
fighting = false;
pool.paint();
expect(built === 25 && mounted === 24 && idle === 0, "Warmup shares the login deadline and skips unrelated idle jobs");
pool.paint();
expect(built === 29 && mounted === built && !pool.hasPaint(), "Finish pending layout before continuing warmup");
pool.step();
expect(idle === 1, "Unrelated work resumes on the normal driver");
print("startup paint ok");
