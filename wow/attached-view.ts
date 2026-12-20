import type { OwnedRecord } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import { currentServices, runModuleSetup } from "../src/service-context";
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

type AttachmentOptions = Omit<NativeViewOptions, "bindings" | "manualTextBindings" | "completeStagedMount" | "unprotectedOnly">;

/** Attach JSX to an existing frame. The lifetime owns the attachment, including failed setup. */
export function attachView(this: void, owner: RuntimeScope | "addon", parent: FrameParent,
    render: (this: void, lifetime: RuntimeScope) => UIElement, options?: AttachmentOptions,
): Result<AttachedView> {
    const host = appContext();
    const lifetime = owner === "addon" ? host?.scope : owner;
    if (!host || !host.scope.isActive() || !lifetime?.isActive()) return fail("Cannot attach a view without an active owner");
    // Attached dialogs share the app's dismissal stack, even on a Blizzard-owned parent.
    const shared = host.theme.elementEvents;
    const mounted = mountNative(parent, host.runtime, render, shared === undefined || options?.elementEvents !== undefined
        ? options
        : { ...options as OwnedRecord<AttachmentOptions> | undefined, elementEvents: shared });
    if (!mounted.ok) return mounted;
    const view = mounted.value;
    const registered = lifetime.onDispose(view.dispose);
    if (!registered.ok) {
        const released = view.dispose();
        return released.ok ? registered : released;
    }
    return ok({ frame: view.frame, lifetime: view.lifetime, dispose: () => registered.value() ? view.dispose() : ok(undefined) });
}

/** Own one replaceable attachment. Repeated notifications for the same host reuse its frame. */
export function useAttachedView(this: void, render: (this: void) => UIElement, options?: AttachmentOptions) {
    const owner = currentScope();
    if (owner === undefined) throw new Error("useAttachedView requires an active lifetime");
    const resolve = currentServices();
    const setup = resolve === undefined ? render : () => runModuleSetup(owner, resolve, render);
    let host: FrameParent | undefined;
    let current: AttachedView | undefined;
    return (parent: FrameParent): Result<Frame> => {
        if (!owner.isActive()) return fail("Cannot replace a view after disposal");
        if (host === parent && current !== undefined) return ok(current.frame);
        const released = current?.dispose();
        current = undefined;
        if (released?.ok === false) return released;
        const next = attachView(owner, parent, setup, options);
        if (!next.ok) return next;
        host = parent;
        current = next.value;
        return ok(current.frame);
    };
}
