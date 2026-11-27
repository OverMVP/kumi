import { createFrameDriver } from "../src/frame-scheduler";
import { clock } from "./clock";
import { rawField } from "./lua-table";
import { api } from "./native";

const profileClock = rawField<(this: void) => number>(api, "debugprofilestop");

/** The addon's frame clock and combat state for the scheduler. */
export const frameTiming = {
    nowMs: () => profileClock?.() ?? api.GetTime() * 1000,
    inCombat: () => api.InCombatLockdown() === true,
};
export const frameDriver = createFrameDriver(clock, frameTiming);
