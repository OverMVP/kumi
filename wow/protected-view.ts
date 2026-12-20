import { hostFrames } from "../src/frame-scheduler";
import type { UIElement } from "../src/elements";
import { devBuild } from "../src/dev-build";
import type { FrameDriver } from "../src/frame-scheduler";
import { startupFrames } from "../src/startup";
import { ownedMap, type OwnedRecord } from "../src/owned-collections";
import { devViewTiming } from "./dev-mark";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { formatFailure, ok, type Failure, type Result } from "../src/result";
import { createRuntime, type Runtime, type RuntimeScope } from "../src/runtime";
import { unlockedActionSlot } from "./action-button";
import { clock } from "./clock";
import { isUnprotectedRegion } from "./frame-access";
import type { Frame } from "./frames";
import { api, reveal } from "./native";
import { physicalPixel } from "./pixel";
import { protect } from "./protect";
import { secretSafeEquals } from "./secret-ref";
import { createProtectedLayoutUpdate } from "./protected-layout";
import { frameTiming } from "./frame-timing";
import { mountNative, type NativeViewOptions } from "./view";

interface ProtectedView {
    refresh(this: void): Result<void>;
    refreshDisplay(this: void): Result<void>;
}

export interface ProtectedViewOptions extends Omit<NativeViewOptions, "unprotectedOnly"> {
    /** Opt in to combat updates for an unprotected visual tree after it mounts. */
    readonly combatUpdates?: true;
    /** Allow an owned, unprotected visual tree to mount and update in combat. */
    readonly combatMount?: true;
}

function report(error: Failure) {
    api.geterrorhandler()(formatFailure(error));
}

/** Defer protected work to the end of combat. Visual views can opt in to an earlier mount. */
export function mountProtectedView(this: void, host: Runtime, owner: RuntimeScope,
    render: (this: void, scope: RuntimeScope, refresh: ProtectedView["refresh"], pixel: ReadonlyRef<number>) => UIElement,
    options: ProtectedViewOptions = {}, label = "Protected JSX view"): Result<ProtectedView> {
    type Mount = Extract<ReturnType<typeof mountNative>, { ok: true }>["value"];
    let view: Mount | undefined;
    const pixel = ref(physicalPixel(api.UIParent as Frame));
    const key = {};
    // The view's host job comes back with every update burst: keep its entry in the host queue.
    const frames = hostFrames(owner);
    const parent = startupFrames(frames);
    const updateJob = { label, retain: true, scheduling: owner.scheduling, startup: undefined as typeof parent | undefined };
    let measure = false;
    let flush = false;
    let refreshingInCombat = false;

    function drive() {
        if (!owner.isActive()) return;
        const updated = requestUpdate();
        if (!updated.ok) return updated;
    }

    // The driver's callbacks are shared by every start, so an update burst after an idle period allocates nothing.
    let cancelWait: (() => void) | undefined;
    const enqueue = () => { if (owner.isActive()) frames.queue(key, drive, updateJob); };
    const cancelDrive = () => {
        const waiting = cancelWait;
        cancelWait = undefined;
        if (waiting !== undefined) waiting();
        frames.cancel(key);
    };
    const driver: FrameDriver = {
        batchHost: frames.batchHost ?? frames,
        nowMs: frameTiming.nowMs,
        remainingMs: frames.remainingMs,
        start: (_step, delay) => {
            if (delay > 0) cancelWait = clock(delay, enqueue);
            else enqueue();
            return cancelDrive;
        },
    };
    // The view's own scheduler runs inside one host job, with the host's per-frame limits.
    const runtime = createRuntime(clock, report, protect, {
        ...host.frameLimits as OwnedRecord<typeof host.frameLimits>, driver, computedEquals: secretSafeEquals,
        scheduling: owner.scheduling,
    });
    const child = startupFrames(runtime.frameJobs);
    updateJob.startup = child;

    let profileInner: FrameDriver["onJob"];


    function refreshMounted(mounted: Mount) {
        if (measure) {
            pixel.value = physicalPixel(mounted.frame as Frame);
            measure = false;
        }
        const urgent = flush;
        flush = false;
        if (devBuild) {
            if (devViewTiming() !== undefined && profileInner === undefined) {
                const names = ownedMap<string, string>();
                profileInner = (job: string, ms: number) => {
                    let name = names.get(job);
                    if (name === undefined) {
                        name = label + " / " + job;
                        names.set(job, name);
                    }
                    if (job === "Reactive flush") devViewTiming()?.(name, ms, driver.reactiveSteps, options.layoutLabel);
                    else devViewTiming()?.(name, ms);
                };
            }
            driver.onJob = devViewTiming() === undefined ? undefined : profileInner;
        }
        if (parent.painting?.()) child.paint();
        else runtime.frameJobs.step(urgent);
    }

    const visualUpdates = options.combatMount ?? options.combatUpdates;
    function commit(this: void) {
        if (view !== undefined) {
            refreshMounted(view);
            return;
        }
        const mounted = mountNative(api.UIParent, runtime, scope => render(scope, refresh, pixel), {
            ...options as OwnedRecord<NativeViewOptions>, bindings: undefined, initialLayout: "sync",
            unprotectedOnly: visualUpdates,
        });
        if (!mounted.ok) return mounted;
        view = mounted.value;
        const frame = view.frame as Frame;
        frame.SetClampedToScreen(true);
        pixel.value = physicalPixel(frame);
    }
    const guarded = createProtectedLayoutUpdate(commit, { scope: owner, label: updateJob.label });
    if (!guarded.ok) return guarded;
    const update = guarded.value;

    function requestUpdate(): Result<void> {
        const allowed = view === undefined ? options.combatMount : visualUpdates;
        if (!owner.isActive() || allowed !== true || reveal(api.InCombatLockdown()) !== true
            || !isUnprotectedRegion((view?.frame ?? api.UIParent) as Frame)) {
            return update.request();
        }
        if (refreshingInCombat) {
            frames.queue(key, drive, updateJob);
            return ok(undefined);
        }
        refreshingInCombat = true;
        const refreshed = protect(commit);
        refreshingInCombat = false;
        return refreshed.ok ? refreshed.value ?? ok(undefined) : refreshed;
    }

    const refresh = () => { flush = true; return requestUpdate(); };

    const subscription = owner.onDispose(() => {
        frames.cancel(key);
        const mounted = view;
        view = undefined;
        if (mounted === undefined) return;
        if (unlockedActionSlot()) return mounted.dispose();
        const cleanup = host.scope();
        const waiting = createProtectedLayoutUpdate(() => {
            const disposed = mounted.dispose();
            cleanup.dispose();
            if (!disposed.ok) return disposed;
        }, { scope: cleanup, label: "Dispose protected JSX view" });
        if (waiting.ok) return waiting.value.request();
        cleanup.dispose();
        return waiting;
    });
    if (!subscription.ok) return subscription;
    const mounted = refresh();
    return mounted.ok ? ok({
        refresh,
        refreshDisplay: () => { measure = true; return requestUpdate(); },
    }) : mounted;
}
