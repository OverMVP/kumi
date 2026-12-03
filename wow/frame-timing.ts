import { createFrameDriver, type FrameDriver, type FrameStep } from "../src/frame-scheduler";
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
 * The first active scheduler runs from OnUpdate while work is due, so a busy frame allocates no timer. Longer waits
 * and concurrent schedulers use independent C_Timer requests.
 */
const keepAliveMs = 500;

function createOnUpdateDriver(): FrameDriver {
    const concurrent = createFrameDriver(clock, frameTiming);
    let frame: UpdateFrame | undefined;
    let current: FrameStep | undefined;
    let timer: Cancel | undefined;
    let updating = false;
    let generation = 0;

    function stop() {
        if (updating && frame !== undefined) frame.SetScript("OnUpdate", undefined);
        updating = false;
    }

    function wait(delay: number, request: number) {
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
            if (request !== generation || current === undefined) return;
            timer = undefined;
            wait(0, request);
        });
    }

    function update() {
        const step = current;
        if (step === undefined) {
            stop();
            return;
        }
        const request = generation;
        const delay = step();
        if (request !== generation || current === undefined) return;
        if (delay === undefined) {
            current = undefined;
            stop();
        } else if (delay > 0) wait(delay, request);
    }

    return {
        nowMs: frameTiming.nowMs,
        inCombat: frameTiming.inCombat,
        // Bursts of game events a few frames apart keep one OnUpdate handler instead of setting it each frame.
        keepAliveMs: keepAliveMs,
        start(step, delaySeconds) {
            if (current !== undefined) return concurrent.start(step, delaySeconds);
            const request = ++generation;
            current = step;
            wait(delaySeconds, request);
            return () => {
                if (request !== generation || current === undefined) return;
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
