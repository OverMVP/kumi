import type { RuntimeScope } from "../src/runtime";
import type { Frame } from "./frames";
import { reveal } from "./native";
import { hookScript } from "./native-hooks";
import { protect } from "./protect";

/** Coalesce updates while hidden and resume the latest one when the frame is shown. */
export function scheduleVisibleFrameUpdate<T>(this: void, scope: RuntimeScope, stage: Frame, label: string,
    apply: (this: void, value: T) => void, report: (this: void, reason: string) => void): (this: void, value: T) => void {
    const key = {};
    let pending: { value: T } | undefined;
    const cancel = () => scope.frameJobs.cancel(key);
    const ready = () => scope.isActive() && reveal(stage.IsVisible()) === true;
    const queue = () => {
        if (pending === undefined || !ready()) return;
        scope.frameJobs.queue(key, () => {
            if (pending === undefined || !ready()) return;
            const { value } = pending;
            pending = undefined;
            const result = protect(() => apply(value));
            if (!result.ok) report(result.reason);
        }, { lane: "normal", label });
    };
    const shown = hookScript(stage, "OnShow", queue, scope);
    if (!shown.ok) report(shown.reason);
    const hidden = hookScript(stage, "OnHide", cancel, scope);
    if (!hidden.ok) report(hidden.reason);
    scope.onDispose(() => { pending = undefined; cancel(); });
    return (value: T) => {
        if (!scope.isActive()) return;
        pending = { value };
        queue();
    };
}
