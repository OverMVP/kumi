import { api } from "../../wow/native";
import { frameDriver } from "../../wow/frame-timing";

declare function error(this: void, message: string): never;

function check(condition: unknown, message: string) {
    if (!condition) error(message);
}

let update: ((this: void) => void) | undefined;
let scriptWrites = 0;
let timers = 0;
let pendingTimer: ((this: void) => void) | undefined;
const native = api as unknown as {
    CreateFrame(this: void, kind: string): object;
    C_Timer: { NewTimer(this: void, seconds: number, callback: (this: void) => void): { Cancel(this: void): void } };
    GetTime(this: void): number;
};
native.GetTime = () => 0;
native.CreateFrame = () => ({
    SetScript(_script: string, handler?: (this: void) => void) {
        scriptWrites++;
        update = handler;
    },
});
native.C_Timer = {
    NewTimer(_seconds, callback) {
        timers++;
        pendingTimer = callback;
        return { Cancel: () => { if (pendingTimer === callback) pendingTimer = undefined; } };
    },
};

function fireTimer() {
    const callback = pendingTimer;
    pendingTimer = undefined;
    callback?.();
}

let steps = 0;
let next: number | undefined = 0;
const cancel = frameDriver.start(() => {
    steps++;
    return next;
}, 0);
check(update !== undefined && timers === 0, "Due work runs from OnUpdate without a timer");
update?.();
update?.();
check(steps === 2 && update !== undefined && scriptWrites === 1, "A busy driver keeps one OnUpdate handler across frames");
next = 5;
update?.();
check(steps === 3 && update === undefined && timers === 1, "A long wait clears OnUpdate and uses one timer");
next = undefined;
fireTimer();
check(update !== undefined, "The timer resumes OnUpdate");
update?.();
check(steps === 4 && update === undefined, "Finished work clears OnUpdate");
cancel();
const stop = frameDriver.start(() => { steps++; return 0; }, 0);
stop();
check(update === undefined, "Cancelling the driver clears OnUpdate");

let primarySteps = 0;
let concurrentSteps = 0;
const stopPrimary = frameDriver.start(() => { primarySteps++; return 0; }, 0);
const stopConcurrent = frameDriver.start(() => { concurrentSteps++; return 0; }, 0);
update?.();
fireTimer();
check(primarySteps === 1 && concurrentSteps === 1, "Concurrent requests both get a turn");
stopConcurrent();
update?.();
check(primarySteps === 2 && pendingTimer === undefined, "Cancelling a concurrent request leaves OnUpdate active");
frameDriver.start(() => { concurrentSteps++; return undefined; }, 0);
stopPrimary();
fireTimer();
check(update === undefined && concurrentSteps === 2, "Cancelling OnUpdate leaves a concurrent timer active");

function once(this: void) { return undefined; }
const stopped = frameDriver.start(once, 0);
update?.();
frameDriver.start(once, 0);
stopped();
check(update !== undefined, "An old cancellation cannot cancel a later request with the same callback");
update?.();
