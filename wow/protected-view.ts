import type { UIElement } from "../src/elements";
import type { FrameDriver } from "../src/frame-scheduler";
import type { OwnedRecord } from "../src/owned-collections";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { formatFailure, ok, type Failure, type Result } from "../src/result";
import { createRuntime, type Runtime, type RuntimeScope } from "../src/runtime";
import { unlockedActionSlot } from "./action-button";
import { clock } from "./clock";
import type { Frame } from "./frames";
import { api } from "./native";
import { physicalPixel } from "./pixel";
import { protect } from "./protect";
import { createProtectedLayoutUpdate } from "./protected-layout";
import { frameTiming } from "./frame-timing";
import { mountNative, type NativeViewOptions } from "./view";

interface ProtectedView {
    refresh(this: void): Result<void>;
    refreshDisplay(this: void): Result<void>;
}

function report(error: Failure) {
    api.geterrorhandler()(formatFailure(error));
}

/** Run only invalidated JSX effects when a protected view may write to the client. */
export function mountProtectedView(this: void, host: Runtime, owner: RuntimeScope,
    render: (this: void, scope: RuntimeScope, refresh: ProtectedView["refresh"], pixel: ReadonlyRef<number>) => UIElement,
    options: NativeViewOptions = {}): Result<ProtectedView> {
    type Mount = Extract<ReturnType<typeof mountNative>, { ok: true }>["value"];
    let view: Mount | undefined;
    const pixel = ref(physicalPixel(api.UIParent as Frame));
    const key = {};
    let measure = false;
    let flush = false;

    function drive() {
        if (!owner.isActive()) return;
        const updated = update.request();
        if (!updated.ok) return updated;
    }

    const driver: FrameDriver = {
        nowMs: frameTiming.nowMs,
        remainingMs: owner.frameJobs.remainingMs,
        start: (_step, delay) => {
            const enqueue = () => { if (owner.isActive()) owner.frameJobs.queue(key, drive); };
            const cancel = delay > 0 ? clock(delay, enqueue) : undefined;
            if (cancel === undefined) enqueue();
            return () => {
                cancel?.();
                owner.frameJobs.cancel(key);
            };
        },
    };
    const runtime = createRuntime(clock, report, protect, { driver });
    const guarded = createProtectedLayoutUpdate(() => {
        if (view !== undefined) {
            if (measure) {
                pixel.value = physicalPixel(view.frame as Frame);
                measure = false;
            }
            const urgent = flush;
            flush = false;
            runtime.frameJobs.step(urgent);
            return;
        }
        const mounted = mountNative(api.UIParent, runtime, scope => render(scope, refresh, pixel), {
            ...options as OwnedRecord<NativeViewOptions>, bindings: undefined, initialLayout: "sync",
        });
        if (!mounted.ok) return mounted;
        view = mounted.value;
        const frame = view.frame as Frame;
        frame.SetClampedToScreen(true);
        pixel.value = physicalPixel(frame);
    }, { scope: owner, label: "Protected JSX view" });
    if (!guarded.ok) return guarded;
    const update = guarded.value;
    const refresh = () => { flush = true; return update.request(); };

    const subscription = owner.onDispose(() => {
        owner.frameJobs.cancel(key);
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
        refreshDisplay: () => { measure = true; return update.request(); },
    }) : mounted;
}
