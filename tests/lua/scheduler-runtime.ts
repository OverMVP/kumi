import { bindingComputed, computedSnapshot } from "../../src/reactivity";
import { createFrameScheduler, type FrameDriver, type FrameStep } from "../../src/frame-scheduler";
import { ref } from "../../src/reactivity";
import { createRuntime } from "../../src/runtime";
import { fail, ok, type Protect } from "../../src/result";
import { createScheduler, type Job } from "../../src/scheduler";

declare function print(this: void, message: string): void;
declare function collectgarbage(this: void, action: "collect" | "stop" | "restart" | "count"): number;

function check(condition: unknown, message: string) {
    if (!condition) throw new Error(message);
}

function checkNestedTeardown() {
    const owner = createRuntime(() => () => {}).scope();
    const source = ref(0);
    const order: string[] = [];
    const nested = owner.fork();
    const watcher = owner.watchEffect(() => { order.push("parent" + source.value); });
    const childWatcher = nested.watchEffect(() => { order.push("child" + source.value); });
    check(watcher.ok && childWatcher.ok, "Both scopes are subscribed");
    nested.onDispose(() => { source.value = 1; order.push("child cleanup"); });
    owner.onDispose(() => { order.push("parent cleanup"); });
    check(owner.dispose().ok && owner.dispose().ok, "Disposal is idempotent");
    check(order.join(",") === "parent0,child0,child cleanup,parent cleanup",
        "Stop parent observers before a child cleanup mutates shared state");
}

function checkScopeDisposal() {
    const parent = createRuntime(() => () => {}).scope();
    const child = parent.fork();
    const source = child.computed(() => 42);
    const consumer = bindingComputed(parent, () => computedSnapshot(source));
    const initial = consumer.result;
    check(initial.ok && initial.value === 42, "A live consumer reads an active child computation");
    check(child.dispose().ok && !consumer.result.ok, "Disposing a child invalidates the parent's cached value");

    const failing = parent.fork();
    const sibling = parent.fork();
    let siblingClosed = false;
    failing.onDispose(() => fail("child cleanup failed"));
    sibling.onDispose(() => { siblingClosed = true; });
    const closed = parent.dispose();
    check(!closed.ok && closed.reason === "child cleanup failed", "A parent reports a returned child cleanup failure");
    check(siblingClosed, "A child failure leaves the other cleanup handlers runnable");
}

function checkPendingDisposal() {
    let pending: FrameStep | undefined;
    const driver: FrameDriver = {
        start: step => {
            pending = step;
            return () => { if (pending === step) pending = undefined; };
        },
    };
    const runtime = createRuntime(() => () => {}, undefined, undefined, { driver });
    const signal = ref(0);
    let writes = 0;
    function open() {
        const scope = runtime.scope();
        scope.watch(() => signal.value, value => { writes += value; });
        return scope;
    }
    const first = open();
    const second = open();
    signal.value = 1;
    check(pending !== undefined, "A draw is due");
    first.dispose();
    check(pending !== undefined, "Do not cancel another view's draw");
    second.dispose();
    check(pending === undefined && runtime.frameJobs.step(true) === 0, "Cancel an empty flush on disposal");
    const third = open();
    signal.value = 2;
    runtime.frameJobs.step(true);
    check(writes === 2, "A new owner can still request a draw");
    let ticks = 0;
    signal.value = 3;
    runtime.nextTick(() => { ticks++; });
    third.dispose();
    runtime.frameJobs.step(true);
    check(ticks === 1 && writes === 2, "Release nextTick even when the last draw is cancelled");
}

function checkNamedScopeTicks() {
    const labels: string[] = [];
    const driver: FrameDriver = { start: () => () => {}, nowMs: () => 0, onJob: label => { labels.push(label); } };
    const runtime = createRuntime(() => () => {}, undefined, undefined, { driver });
    const owner = runtime.scope();
    const child = owner.fork();
    let runs = 0;
    owner.nextTick(() => { runs++; }, "Next tick / owner");
    child.nextTick(() => { runs += 10; }, "Next tick / child");
    owner.nextTick(() => { runs++; });
    child.dispose();
    runtime.frameJobs.step();
    check(runs === 2 && labels.join(",") === "Next tick / owner,Next tick / child,Next tick",
        "Scoped callbacks retain their labels and order while disposal still suppresses execution");
    owner.dispose();
}

function checkScopeOwnership() {
    const runtime = createRuntime(() => () => {});
    const parent = runtime.scope();
    const order: string[] = [];
    parent.onDispose(() => { order.push("first"); });
    const child = parent.fork();
    child.onDispose(() => { order.push("child"); });
    const early = parent.fork();
    early.onDispose(() => { order.push("early"); });
    const removed = parent.onDispose(() => { order.push("removed"); });
    parent.onDispose(() => { order.push("last"); });
    check(early.dispose().ok && order.join(",") === "early", "A child disposed first runs only its own cleanups");
    check(removed.ok && removed.value() && !removed.value(), "A cleanup is removed once");
    check(parent.dispose().ok && order.join(",") === "early,first,child,last",
        "A parent runs its cleanups and disposes its children in the order they were added");
    check(!child.isActive() && !child.fork().isActive(), "A disposed parent closes its children and later forks");

    const host = runtime.scope();
    for (let index = 0; index < 200; index++) host.fork().dispose();
    const kept = host.fork();
    let keptRuns = 0;
    kept.onDispose(() => { keptRuns++; });
    const churn: ReturnType<typeof host.fork>[] = [];
    for (let index = 0; index < 100; index++) churn.push(host.fork());
    let movedRuns = 0;
    churn[99].onDispose(() => { movedRuns++; });
    for (let index = 0; index < 99; index++) churn[index].dispose();
    check(churn[99].dispose().ok && movedRuns === 1, "A child moved by compaction still leaves its parent");
    check(host.dispose().ok && keptRuns === 1 && movedRuns === 1, "Compaction keeps each child once");
}

function checkRetainedJobs() {
    let step: FrameStep | undefined;
    const stop = () => { step = undefined; };
    const frames = createFrameScheduler({ start(next) { step = next; return stop; } });
    let runs = 0;
    const job = () => { runs++; };
    const options = { label: "Retained", retain: true };
    frames.queue("retained", job, options);
    check(frames.queued("retained") === "normal", "A retained job is queued");
    check(frames.step() === 0 && runs === 1 && frames.queued("retained") === undefined,
        "A retained job runs and leaves no queued work");
    frames.queue("retained", job, options);
    check(frames.step() === 0 && runs === 2, "A retained job runs again from its kept entry");
    frames.queue("retained", job, options);
    frames.cancel("retained");
    check(frames.step() === 0 && runs === 2 && frames.inspect().jobs.length === 0, "Cancelling a retained job drops it");
    frames.queue("retained", () => { runs++; return true; }, options);
    check(frames.step() === 1 && runs === 3, "A sliced retained job stays queued");
    frames.cancel("retained");

    frames.queue("retained", job, options);
    step?.();
    collectgarbage("collect");
    collectgarbage("stop");
    const before = collectgarbage("count");
    for (let index = 0; index < 200; index++) {
        frames.queue("retained", job, options);
        step?.();
    }
    const grown = collectgarbage("count") - before;
    collectgarbage("restart");
    check(runs === 204 && grown < 1, "A retained job queued by the driver again and again allocates nothing");
}

function checkDriverKeepAlive() {
    let time = 0;
    let step: FrameStep | undefined;
    let starts = 0;
    const frames = createFrameScheduler({
        nowMs: () => time,
        keepAliveMs: 100,
        start(next) {
            starts++;
            step = next;
            // Like the WoW driver, every start allocates its cancel function.
            return () => { step = undefined; };
        },
    });
    let runs = 0;
    const job = () => { runs++; };
    // The reactive flush is queued like this: a retained key.
    const options = { retain: true };
    frames.queue("burst", job, options);
    check(starts === 1 && step !== undefined, "Work starts the driver");
    check(step?.() === 0 && runs === 1, "The driver keeps stepping after its last job");
    time = 50;
    frames.queue("burst", job, options);
    check(starts === 1 && step?.() === 0 && runs === 2, "Work within the idle window reuses the running driver");
    time = 120;
    check(step?.() === 0, "Each job restarts the idle window");
    time = 200;
    check(step?.() === undefined, "The driver stops once the idle window passes");
    frames.queue("burst", job, options);
    check(starts === 2, "Later work starts the driver again");
    step?.();

    collectgarbage("collect");
    collectgarbage("stop");
    const before = collectgarbage("count");
    for (let burst = 0; burst < 200; burst++) {
        time += 16;
        frames.queue("burst", job, options);
        step?.();
    }
    const grown = collectgarbage("count") - before;
    collectgarbage("restart");
    check(starts === 2 && grown < 1, "Bursts a frame apart keep one driver and allocate nothing");
}

function createHarness() {
    let step: FrameStep | undefined;
    const failures: string[] = [];
    const scheduler = createScheduler(() => () => {}, failure => failures.push(failure.reason), undefined, {
        driver: {
            start(next) {
                step = next;
                return () => { step = undefined; };
            },
        },
    });

    function frame() {
        if (step && step() === undefined) step = undefined;
    }

    function drain() {
        for (let frameNumber = 0; frameNumber < 400 && step; frameNumber++) frame();
        check(!step, "The reactive queue settles");
    }

    return { scheduler, failures, frame, drain };
}

function checkSteadyExternalLoad() {
    const { scheduler, failures, frame, drain } = createHarness();
    const order: number[] = [];
    const jobs: Job[] = [];
    for (let index = 0; index < 10; index++) {
        const slot = index;
        jobs.push(() => { order.push(slot); });
    }

    for (let pulse = 1; pulse <= 300; pulse++) {
        for (const job of jobs) scheduler.queue(job);
        frame();
        check(order.length === pulse * jobs.length, "One reactive flush runs every queued job within the frame budget");
    }
    drain();
    check(failures.length === 0 && order.length === 3000, "Sustained external invalidations retain every pending job");
    check(order.slice(0, 12).every((index, position) => index === position % jobs.length),
        "Already queued jobs retain their places ahead of newly queued jobs");
}

function checkExpensiveReactiveBatch(cascade: boolean) {
    let now = 0;
    let finished = false;
    const order: number[] = [];
    let visited = 0;
    let named = 0;
    const driver: FrameDriver = {
        start: () => () => {}, nowMs: () => now, inCombat: () => true,
        onJob: label => {
            if (label === "Reactive flush") visited += driver.reactiveSteps ?? 0;
            if (label === "Next tick / after batch") named++;
        },
    };
    const scheduler = createScheduler(() => () => {}, undefined, undefined, { maxJobs: 512, driver });
    const queueBatch = () => {
        for (let index = 0; index < 24; index++) scheduler.queue(() => {
            order.push(index);
            now += 0.25;
        });
    };
    if (cascade) scheduler.queue(queueBatch);
    else queueBatch();
    scheduler.nextTick(() => { finished = true; }, "Next tick / after batch");
    scheduler.frames.step();
    check(order.length === 8 && now === 2 && !finished, "Expensive bindings yield at the combat budget");
    for (let frame = 0; frame < 4; frame++) scheduler.frames.step();
    check(finished && order.length === 24 && order.every((value, index) => value === index),
        "A sliced batch preserves update order and releases nextTick after the last binding");
    check(named === 1 && visited === (cascade ? 25 : 24), "Each slice counts only its own steps and the named callback runs once");
}

function checkSteadyDerivedLoad() {
    const { scheduler, failures, frame, drain } = createHarness();
    const observed: number[] = [];
    for (let index = 0; index < 10; index++) observed.push(0);
    let version = 0;
    const jobs = observed.map((_, index) => {
        function derived() { observed[index] = version; }
        return () => scheduler.queue(derived);
    });

    for (let pulse = 1; pulse <= 300; pulse++) {
        version = pulse;
        for (const job of jobs) scheduler.queue(job);
        frame();
    }
    drain();
    check(failures.length === 0 && observed.every(value => value === version),
        "An externally sustained backlog lets every downstream effect observe the final update");
}

function checkCascadeReuse() {
    const cancel = () => {};
    let step: FrameStep | undefined;
    const scheduler = createScheduler(() => cancel, undefined, undefined, {
        driver: { start(next) { step = next; return cancel; } },
    });
    let runs = 0;
    function leaf() { runs++; }
    function left() { scheduler.queue(leaf); }
    function right() { scheduler.queue(leaf); }
    function root() {
        scheduler.queue(left);
        scheduler.queue(right);
    }
    function pulse() {
        scheduler.queue(root);
        step?.();
    }
    pulse();
    collectgarbage("collect");
    collectgarbage("stop");
    // Full GC can shrink the Lua stack. Warm it again before measuring steady-state growth.
    const cold = collectgarbage("count");
    for (let i = 0; i < 200; i++) pulse();
    const before = collectgarbage("count");
    for (let i = 0; i < 2000; i++) pulse();
    const growth = collectgarbage("count") - before;
    collectgarbage("restart");
    print("Cascade storage: " + String(before - cold) + " KiB for 200 warmup pulses, " + String(growth) + " KiB for 2000 more");
    check(runs === 2201, "Each fanout coalesces its shared leaf");
    check(growth < 1, "Warmed cascade allocated " + String(growth) + " KiB");
}

function checkFiniteFanout() {
    const { scheduler, failures, drain } = createHarness();
    let firstRuns = 0;
    let secondRuns = 0;
    let leafRuns = 0;
    function leaf() { leafRuns++; }
    function first() {
        scheduler.queue(leaf);
        scheduler.queue(++firstRuns < 75 ? first : second);
    }
    function second() {
        scheduler.queue(leaf);
        if (++secondRuns < 75) scheduler.queue(second);
    }

    scheduler.queue(first);
    drain();
    check(failures.length === 0 && leafRuns === 150, "A downstream effect may run more than 100 times across finite branches");
}

function checkExternalRefresh() {
    const { scheduler, failures, frame, drain } = createHarness();
    let runs = 0;
    let limit = 90;
    let ticks = 0;
    function repeat() {
        if (++runs < limit) scheduler.queue(repeat);
    }

    scheduler.queue(repeat);
    scheduler.nextTick(() => { ticks++; });
    frame();
    check(runs === 90 && failures.length === 0, "A cascade below the settle limit finishes in one flush");
    limit = 180;
    scheduler.queue(repeat);
    drain();
    check(failures.length === 0 && runs === 180 && ticks === 1,
        "An external invalidation starts a new causal chain and next tick still runs once");
}

function checkTickUnderExternalLoad() {
    const { scheduler, failures, frame, drain } = createHarness();
    const jobs: Job[] = [];
    let runs = 0;
    const ticks: number[] = [];
    for (let index = 0; index < 10; index++) jobs.push(() => { runs++; });

    for (const job of jobs) scheduler.queue(job);
    scheduler.nextTick(() => { ticks.push(runs); });
    for (let pulse = 1; pulse <= 3; pulse++) {
        frame();
        for (const job of jobs) scheduler.queue(job);
    }

    check(ticks.length === 1 && ticks[0] >= jobs.length && ticks[0] < runs,
        "Next tick runs after previously queued work even while new work keeps arriving");
    drain();
    check(failures.length === 0 && ticks.length === 1, "Next tick runs exactly once");
}

function checkTickOrder() {
    const { scheduler, drain } = createHarness();
    const order: string[] = [];
    const child: Job = () => {
        order.push("child");
        scheduler.queue(() => { order.push("leaf"); });
    };
    const canceled: Job = () => { order.push("canceled"); };

    scheduler.queue(() => scheduler.queue(child));
    scheduler.nextTick(() => {
        order.push("first");
        scheduler.nextTick(() => { order.push("fourth"); });
    });
    scheduler.queue(child);
    scheduler.queue(canceled);
    scheduler.nextTick(() => { order.push("second"); });
    scheduler.cancel(canceled);
    scheduler.nextTick(() => { order.push("third"); });

    drain();
    check(order.join(",") === "child,leaf,first,second,third,fourth",
        "Next tick callbacks retain FIFO order after descendants, coalescing, and cancellation");
}


function checkCycles() {
    const { scheduler, failures, frame, drain } = createHarness();
    let selfRuns = 0;
    let firstRuns = 0;
    let secondRuns = 0;
    let stableRuns = 0;
    let repeat = true;
    function self() {
        selfRuns++;
        if (repeat) {
            scheduler.queue(self);
            scheduler.queue(self);
        }
    }
    function first() {
        firstRuns++;
        scheduler.queue(second);
    }
    function second() {
        secondRuns++;
        scheduler.queue(first);
    }
    const stable: Job = () => { stableRuns++; };

    scheduler.queue(self);
    scheduler.queue(first);
    for (let frameNumber = 0; frameNumber < 300; frameNumber++) {
        scheduler.queue(stable);
        frame();
    }
    drain();
    check(selfRuns === 100 && firstRuns === 100 && secondRuns === 100, "Self and mutual cycles stop at the per-effect limit");
    check(stableRuns === 300 && failures.length === 2 && failures.every(reason => reason === "Reactive updates did not settle"),
        "Each cycle reports once without interfering with unrelated external updates");

    repeat = false;
    scheduler.queue(self);
    drain();
    check(selfRuns === 101 && failures.length === 2, "A new external invalidation can run a previously blocked effect");
}

function checkSharedFrameBudget() {
    let time = 0;
    let combat = true;
    let clockStep: FrameStep | undefined;
    const frames = createFrameScheduler({
        nowMs: () => time,
        inCombat: () => combat,
        start(step) {
            clockStep = step;
            return () => { clockStep = undefined; };
        },
    });
    const order: string[] = [];
    const user = { lane: "user" } as const;
    const idle = { lane: "idle" } as const;
    function spend(label: string) {
        order.push(label);
        time += combat ? 2 : 4;
    }
    frames.queue(true, () => { spend("user"); return true; }, user);
    frames.queue("normal", () => { spend("old normal"); });
    frames.queue("normal", () => { spend("normal"); });
    frames.queue("idle", () => { spend("idle"); }, idle);
    const stale = clockStep;
    check(frames.inspect().jobs.length === 3 && frames.inspect().current.batched === 1, "Keyed work is coalesced in the shared queue");
    check(frames.step() === 3 && order.join() === "user", "Initial priority spends the combat frame on one user job");
    stale?.();
    check(order.length === 1, "An explicitly stepped frame invalidates its previously scheduled wake");
    clockStep?.();
    check(order.join() === "user,normal", "A continually requeued user job leaves the next frame to normal work");
    for (let frame = 2; frame < 20; frame++) clockStep?.();
    check(!order.includes("idle") && order.length === 20, "Continuous combat work stays within one slow job per frame and defers idle");
    time = 5000;
    clockStep?.();
    check(order[20] === "idle", "Aged idle work receives a turn while combat user work continues");
    combat = false;
    frames.cancel(true);
    frames.queue(false, () => {
        spend("parent");
        frames.queue("child", () => { spend("child"); });
        check(frames.step(true) === 0, "Nested diagnostic steps cannot dispatch");
    }, user);
    frames.queue("idle ready", () => { spend("released"); }, idle);
    frames.combatChanged();
    const start = order.length;
    check(frames.step(true) === 1 && order.slice(start).join() === "parent,released", "Explicit steps retain cutoff and admit idle outside combat");
    check(frames.step(true) === 0 && order.slice(start).join() === "parent,released,child", "Jobs queued by jobs run once in the next step");
    check(clockStep === undefined, "An empty shared queue leaves no scheduled wake");
}

function checkInheritedFrameBudget() {
    let time = 0;
    let parent = 2;
    const frames = createFrameScheduler({
        nowMs: () => time,
        remainingMs: () => parent,
        start: () => () => {},
    });
    check(frames.remainingMs() === 2, "A nested scheduler observes its parent's tighter budget");
    frames.queue("spend", () => { time = 5; });
    frames.queue("deferred", () => {});
    check(frames.step() === 1, "An exhausted local budget still defers a subsequent job");
    parent = -0;
    check(1 / frames.remainingMs() === Infinity, "Signed zero is clamped to positive zero");
    parent = NaN;
    check(Number.isNaN(frames.remainingMs()), "An invalid parent clock remains invalid");
}

const protect: Protect = run => ok(run());

function checkRuntimeFrameLimits() {
    let step: FrameStep | undefined;
    const driver: FrameDriver = {
        nowMs: () => 0,
        start(next: FrameStep) {
            step = next;
            return () => { step = undefined; };
        },
    };
    const runtime = createRuntime(() => () => undefined, () => undefined, protect, { driver, maxJobs: 20 });
    let runs = 0;
    for (let index = 0; index < 30; index++) runtime.frameJobs.queue(index, () => { runs++; });
    step?.();
    check(runs === 20 && runtime.frameLimits.maxJobs === 20, "A runtime runs its configured jobs per frame and exposes its limits");
    const fallback = createRuntime(() => () => undefined, () => undefined, protect, { driver });
    check(fallback.frameLimits.maxJobs === undefined, "A runtime without limits keeps the scheduler defaults");
}

function checkFaultyFrameObservers() {
    const observed: string[] = [];
    let runs = 0;
    const protect: Protect = run => {
        try {
            return ok(run());
        } catch (reason) {
            return fail(String(reason));
        }
    };
    function report(failure: { reason: string }) {
        observed.push(failure.reason);
        throw new Error("broken reporting");
    }
    const frames = createFrameScheduler({
        start: () => () => {},
        onJob: () => { throw new Error("broken measurements"); },
    }, {}, report, protect);
    frames.queue("failure", () => fail("failed task"));
    frames.queue("success", () => { runs++; });
    check(frames.step() === 0 && runs === 1, "Faulty diagnostics do not interrupt other jobs in a frame");
    frames.queue("later", () => { runs++; });
    check(frames.step() === 0 && runs === 2, "The scheduler still dispatches the next frame after a diagnostic failure");
    check(observed[0] === "failed task" && observed[1]?.includes("broken measurements"),
        "The original error and the diagnostic error reach the reporter");

    const reactiveErrorsAt = observed.length;
    const scheduler = createScheduler(() => () => {}, report, protect);
    let completed = 0;
    scheduler.queue(() => fail("failed reactive task"));
    scheduler.queue(() => { completed++; });
    scheduler.nextTick(() => { completed++; });
    scheduler.frames.step();
    scheduler.frames.step();
    check(completed === 2 && observed[reactiveErrorsAt] === "failed reactive task",
        "A throwing reporter leaves remaining reactive work and nextTick runnable");
    scheduler.queue(() => { completed++; });
    scheduler.frames.step();
    check(completed === 3, "The scheduler still queues a new reactive flush");
}

checkNestedTeardown();
checkPendingDisposal();
checkScopeDisposal();
checkNamedScopeTicks();
checkScopeOwnership();
checkRetainedJobs();
checkDriverKeepAlive();
checkFaultyFrameObservers();
checkSteadyExternalLoad();
checkExpensiveReactiveBatch(false);
checkExpensiveReactiveBatch(true);
checkSteadyDerivedLoad();
checkCascadeReuse();
checkFiniteFanout();
checkExternalRefresh();
checkTickUnderExternalLoad();
checkTickOrder();
checkCycles();
checkSharedFrameBudget();
checkInheritedFrameBudget();
checkRuntimeFrameLimits();
