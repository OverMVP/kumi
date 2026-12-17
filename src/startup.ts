import type { FrameScheduler } from "./frame-scheduler";

// Private to the runtime and WoW adapter. No new method on the public scheduler contract.
export interface StartupFrames extends FrameScheduler {
    hasPaint(this: void): boolean;
    painting(this: void): boolean;
    paint(this: void): void;
}

export function startupFrames(this: void, frames: FrameScheduler): StartupFrames {
    return frames as StartupFrames;
}
