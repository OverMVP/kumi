import { hostFrames } from "../src/frame-scheduler";
import type { ModuleReplacement } from "../src/module-ui";
import { ownedMap, ownedSet, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Failure, type Result } from "../src/result";
import type { Runtime, RuntimeScope } from "../src/runtime";
import { protect } from "./protect";
import { createProtectedLayoutUpdate, type ProtectedLayoutUpdate } from "./protected-layout";

const restoring = ownedMap<string, ProtectedLayoutUpdate>();

function runAdapter(id: string, index: number, action: "disable" | "restore", run: ModuleReplacement["disable"]): Result<void> {
    const called = protect(run);
    const result = called.ok ? called.value ?? ok(undefined) : called;
    return result.ok ? result : {
        ok: false,
        reason: "Module " + id + ": " + action + " replacement " + (index + 1) + ": " + result.reason,
        trace: result.trace,
    };
}

function combine(first: Result<void>, second: Result<void>): Result<void> {
    if (first.ok) return second;
    return second.ok ? first : { ok: false, reason: first.reason + "\n" + second.reason, trace: first.trace ?? second.trace };
}

/** Pair native frame takeover with a fully mounted batch of module views. */
export function mountModuleReplacements(this: void, runtime: Runtime, owner: RuntimeScope, id: string,
    adapters: OwnedReadonlyArray<ModuleReplacement>, mount: (this: void, scope: RuntimeScope) => Result<void>): Result<void> {
    let views: RuntimeScope | undefined;
    let attempted = 0;
    let activating = false;
    let initialRequest = true;

    function release() {
        const mounted = views;
        if (mounted === undefined || activating) return;
        views = undefined;
        const cleanup = runtime.scope();
        const restored = ownedSet<number>();
        const update = createProtectedLayoutUpdate(() => {
            let result: Result<void> = ok(undefined);
            for (let index = attempted - 1; index >= 0; index--) {
                if (restored.has(index)) continue;
                const step = runAdapter(id, index, "restore", adapters[index].restore);
                if (step.ok) restored.add(index);
                else result = combine(result, step);
            }
            if (!result.ok) return result;
            const stopped = mounted.dispose();
            restoring.delete(id);
            cleanup.dispose();
            if (!stopped.ok) return stopped;
        }, { scope: cleanup, label: "Restore native UI for " + id });
        if (!update.ok) {
            cleanup.dispose();
            return update;
        }
        restoring.set(id, update.value);
        return update.value.request();
    }

    function mountAndDisable(mounted: RuntimeScope): Result<void> {
        const started = protect(() => mount(mounted));
        const result = started.ok ? started.value : started;
        if (!result.ok) return result;
        for (const adapter of adapters) {
            if (!owner.isActive()) break;
            const index = attempted++;
            const disable = () => runAdapter(id, index, "disable", adapter.disable);
            const disabled = hostFrames(owner).measure?.("Disable native " + id + " adapter " + String(index + 1), disable) ?? disable();
            if (!disabled.ok) return disabled;
        }
        return result;
    }

    function activate(): Result<void> {
        // An earlier unload can still be queued on the frame budget after combat.
        const previous = restoring.get(id);
        if (previous !== undefined) {
            const restored = previous.request();
            if (!restored.ok) return restored;
            if (restoring.has(id)) return fail("Module " + id + ": previous replacement is still restoring");
        }
        if (!owner.isActive()) return ok(undefined);
        const mounted = runtime.scope();
        views = mounted;
        activating = true;
        const result = mountAndDisable(mounted);
        activating = false;
        return result.ok && owner.isActive() ? result : combine(result, release() ?? ok(undefined));
    }

    const cleanup = owner.onDispose(release);
    if (!cleanup.ok) return cleanup;
    const update = createProtectedLayoutUpdate((): Failure | void => {
        const result = activate();
        if (result.ok) return;
        const rolledBack = initialRequest ? result : combine(result, owner.dispose());
        if (!rolledBack.ok) return rolledBack;
    }, { scope: owner, label: "Replace native UI for " + id });
    if (!update.ok) return update;
    const requested = update.value.request();
    initialRequest = false;
    return requested;
}
