import type { RuntimeScope } from "../src/runtime";
import { createFrameJob } from "../src/frame-scheduler";
import type { Frame } from "./frames";
import { reveal } from "./native";
import { hookScript } from "./native-hooks";
import { protectWrite } from "./protect";

/** Coalesce updates while hidden and resume the latest one when the frame is shown. */
export function scheduleVisibleFrameUpdate<T>(this: void, scope: RuntimeScope, stage: Frame, label: string,
    apply: (this: void, value: T) => void, report: (this: void, reason: string) => void): (this: void, value: T) => void {
    let pending = false;
    let latest: T | undefined;
    const ready = () => scope.isActive() && reveal(stage.IsVisible()) === true;
    const job = createFrameJob(scope, () => {
        if (!pending || !ready()) return;
        const value = latest as T;
        pending = false;
        latest = undefined;
        const result = protectWrite(apply, value);
        if (!result.ok) report(result.reason);
    }, { label });
    if (!job.ok) {
        report(job.reason);
        return () => {};
    }
    const { schedule, cancel } = job.value;
    const queue = () => { if (pending && ready()) schedule(); };
    const shown = hookScript(stage, "OnShow", queue, scope);
    if (!shown.ok) report(shown.reason);
    const hidden = hookScript(stage, "OnHide", cancel, scope);
    if (!hidden.ok) report(hidden.reason);
    scope.onDispose(() => { pending = false; latest = undefined; });
    return (value: T) => {
        if (!scope.isActive()) return;
        pending = true;
        latest = value;
        queue();
    };
}
