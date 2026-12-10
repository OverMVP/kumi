import type { FrameStep } from "../../src/frame-scheduler";
import { fail, ok } from "../../src/result";
import { createRuntime } from "../../src/runtime";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

let step: FrameStep | undefined;
const failures: string[] = [];
const runtime = createRuntime(() => () => {}, failure => { failures.push(failure.reason); }, undefined, {
    driver: {
        start(next) {
            step = next;
            return () => { if (step === next) step = undefined; };
        },
    },
});

function tick() {
    for (let guard = 0; guard < 8 && step !== undefined; guard++) step();
}

const scope = runtime.scope();
scope.report(fail("lost the window"));
check(failures.length === 0, "A failure is reported on the next tick, not at once");
tick();
check(failures.length === 1 && failures[0] === "lost the window", "A failed result reaches the runtime's error channel");

scope.report(ok(undefined));
scope.report(ok(5));
scope.report(undefined);
tick();
check(failures.length === 1, "A success and undefined report nothing");

// The same call reports the failure of a forked scope, and a disposed scope drops it, as nextTick does.
const child = scope.fork();
child.report(fail("from a child"));
tick();
check(failures.length === 2 && failures[1] === "from a child", "A forked scope reports through the same runtime");
const gone = scope.fork();
gone.report(fail("too late"));
check(gone.dispose().ok, "The scope disposes");
tick();
check(failures.length === 2, "A scope disposed before the tick drops the failure");

// The method stays usable when it is passed around detached.
const detached = scope.report;
detached(fail("detached"));
tick();
check(failures.length === 3 && failures[2] === "detached", "The method works without its scope");

print("scope-report checks passed");
