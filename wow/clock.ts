import type { Clock } from "../src/scheduler";
import { api } from "./native";

export const clock: Clock = (seconds, callback) => {
    const timer = api.C_Timer.NewTimer(seconds, callback);
    return () => timer.Cancel();
};
