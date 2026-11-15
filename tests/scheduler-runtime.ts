import type { FrameStep } from "../src/frame-scheduler";
import { createScheduler, type Job } from "../src/scheduler";

function check(condition: unknown, message: string) {
    if (!condition) throw new Error(message);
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
        check(order.length === pulse * 6, "Each frame processes six reactive jobs during sustained load");
    }
    drain();
    check(failures.length === 0 && order.length === 1804, "Sustained external invalidations retain every pending job");
    check(order.slice(0, 12).every((index, position) => index === position % jobs.length),
        "Already queued jobs retain their places ahead of newly queued jobs");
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
    let ticks = 0;
    function repeat() {
        if (++runs < 150) scheduler.queue(repeat);
    }

    scheduler.queue(repeat);
    scheduler.nextTick(() => { ticks++; });
    for (let frameNumber = 0; frameNumber < 75; frameNumber++) frame();
    check(runs === 75 && ticks === 0, "The pending continuation holds next-tick callbacks");
    scheduler.queue(repeat);
    drain();
    check(failures.length === 0 && runs === 150 && ticks === 1,
        "A fresh invalidation refreshes an already queued effect while retaining its next-tick dependency");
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

checkSteadyExternalLoad();
checkSteadyDerivedLoad();
checkFiniteFanout();
checkExternalRefresh();
checkTickUnderExternalLoad();
checkTickOrder();
checkCycles();
