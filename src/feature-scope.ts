import { fail, ok, type Result } from "./result";
import type { RuntimeScope } from "./runtime";
import type { Cancel } from "./scheduler";

export interface FeatureParticipant {
    enable?(this: void, scope: RuntimeScope): Result<void> | void;
    disable?: Cancel;
    subscribe?(this: void, scope: RuntimeScope, ready: (this: void) => boolean): Result<void> | void;
}

export interface FeatureLifecycle {
    add(this: void, participant: FeatureParticipant): void;
    setEnabled(this: void, enabled: boolean): Result<void>;
}

export function createFeatureLifecycle(parent: RuntimeScope): Result<FeatureLifecycle> {
    const participants: FeatureParticipant[] = [];
    let current: RuntimeScope | undefined;
    let transitioning = false;

    function close() {
        const scope = current;
        current = undefined;
        return scope?.dispose() ?? ok(undefined);
    }

    function open(): Result<void> {
        const scope = parent.fork();
        if (!scope.isActive()) return fail("The owning module scope is closed");
        current = scope;
        scope.onDispose(() => { if (current === scope) current = undefined; });
        let ready = false;
        const disable: Cancel[] = [];

        const started = scope.protect(() => {
            for (const participant of participants) {
                if (!scope.isActive()) return fail("Feature scope closed during enable");
                if (participant.disable !== undefined) disable.push(participant.disable);
                const result = participant.enable?.(scope);
                if (result?.ok === false) return result;
            }
            for (const participant of participants) {
                if (!scope.isActive()) return fail("Feature scope closed during subscription");
                const result = participant.subscribe?.(scope, () => ready && scope.isActive());
                if (result?.ok === false) return result;
            }
            return scope.isActive() ? ok(undefined) : fail("Feature scope closed during enable");
        });
        let result = started.ok ? started.value : started;

        for (const stop of disable) {
            const registered = scope.onDispose(stop);
            if (registered.ok) continue;
            const stopped = parent.protect(stop);
            if (!stopped.ok) {
                result = result.ok ? stopped : fail(result.reason + "\nFeature cleanup: " + stopped.reason);
            }
        }

        if (!result.ok) {
            const closed = close();
            return closed.ok ? result : fail(result.reason + "\nFeature cleanup: " + closed.reason);
        }

        ready = true;
        return ok(undefined);
    }

    const linked = parent.onDispose(close);
    if (!linked.ok) return linked;
    return ok({
        add: participant => { participants.push(participant); },
        setEnabled: enabled => {
            if (transitioning) return fail("The feature is already changing state");
            if (enabled === (current?.isActive() === true)) return ok(undefined);
            transitioning = true;
            const result = enabled ? open() : close();
            transitioning = false;
            return result;
        },
    });
}
