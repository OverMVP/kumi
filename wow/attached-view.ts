import type { UIElement } from "../src/elements";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { appContext } from "./app-ui";
import type { FrameParent } from "./frames";
import { mountNative, type Frame, type NativeViewOptions } from "./view";

export interface AttachedView {
    readonly frame: Frame;
    readonly lifetime: RuntimeScope;
    /** Detach early when Blizzard recycles the host. Safe to call after owner cleanup. */
    dispose(this: void): Result<void>;
}

/** Attach JSX to an existing frame. The lifetime owns the attachment, including failed setup. */
export function attachView(this: void, owner: RuntimeScope | "addon", parent: FrameParent,
    render: (this: void, lifetime: RuntimeScope) => UIElement, options?: Omit<NativeViewOptions, "bindings" | "manualTextBindings" | "completeStagedMount" | "unprotectedOnly">,
): Result<AttachedView> {
    const host = appContext();
    const lifetime = owner === "addon" ? host?.scope : owner;
    if (!host || !host.scope.isActive() || !lifetime?.isActive()) return fail("Cannot attach a view without an active owner");
    const mounted = mountNative(parent, host.runtime, render, options);
    if (!mounted.ok) return mounted;
    const view = mounted.value;
    const registered = lifetime.onDispose(view.dispose);
    if (!registered.ok) {
        const released = view.dispose();
        return released.ok ? registered : released;
    }
    return ok({ frame: view.frame, lifetime: view.lifetime, dispose: () => registered.value() ? view.dispose() : ok(undefined) });
}
