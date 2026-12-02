import type { FrameDriver, FrameStep } from "../src/frame-scheduler";
import type { Cancel } from "../src/scheduler";
import { clock } from "./clock";
import { createFrame } from "./frames";
import { rawField } from "./lua-table";
import { api } from "./native";

const profileClock = rawField<(this: void) => number>(api, "debugprofilestop");

/** The addon's frame clock and combat state for the scheduler. */
export const frameTiming = {
    nowMs: () => profileClock?.() ?? api.GetTime() * 1000,
    inCombat: () => api.InCombatLockdown() === true,
};

type UpdateFrame = {
    SetScript(this: UpdateFrame, script: "OnUpdate", handler: ((this: void) => void) | undefined): void;
};

/**
 * Steps the scheduler from one hidden frame's OnUpdate while work is due, so a busy frame allocates no timer. Longer
 * waits, such as idle work, use a C_Timer and leave OnUpdate unset.
 */
function createOnUpdateDriver(): FrameDriver {
    let frame: UpdateFrame | undefined;
    let current: FrameStep | undefined;
    let timer: Cancel | undefined;
    let updating = false;

    function stop() {
        if (updating && frame !== undefined) frame.SetScript("OnUpdate", undefined);
        updating = false;
    }

    function wait(step: FrameStep, delay: number) {
        if (delay <= 0) {
            if (frame === undefined) frame = createFrame("Frame") as unknown as UpdateFrame;
            if (!updating) {
                updating = true;
                frame.SetScript("OnUpdate", update);
            }
            return;
        }
        stop();
        timer = clock(delay, () => {
            timer = undefined;
            if (current === step) wait(step, 0);
        });
    }

    function update() {
        const step = current;
        if (step === undefined) {
            stop();
            return;
        }
        const delay = step();
        if (current !== step) return;
        if (delay === undefined) {
            current = undefined;
            stop();
        } else if (delay > 0) wait(step, delay);
    }

    return {
        nowMs: frameTiming.nowMs,
        inCombat: frameTiming.inCombat,
        start(step, delaySeconds) {
            if (timer !== undefined) {
                timer();
                timer = undefined;
            }
            current = step;
            wait(step, delaySeconds);
            return () => {
                if (current !== step) return;
                current = undefined;
                if (timer !== undefined) {
                    timer();
                    timer = undefined;
                }
                stop();
            };
        },
    };
}

export const frameDriver = createOnUpdateDriver();
