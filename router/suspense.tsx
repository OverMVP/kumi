import { createContext } from "../src/context";
import { createElement, createNode, Fragment, type UIElement, type UINode } from "../src/elements";
import { currentScope } from "../src/reactive-scope";
import { ref } from "../src/reactivity";
import { fail, type Failure } from "../src/result";

export interface SuspenseProps {
    /** Minimum visible time of the fallback in milliseconds. */
    readonly minLoadingTime?: number;
    readonly fallback: UINode;
    readonly children: (this: void) => UIElement;
}

interface Pending {
    ready: boolean;
    elapsed: boolean;
    complete(this: void): void;
}

/** @internal A route releases or cancels its current reveal. */
export interface Suspension {
    ready(this: void): void;
    cancel(this: void): void;
}

const context = createContext<(this: void, complete: Pending["complete"]) => Suspension>();
// Lay out the fallback from the page bounds while the overlay is still hidden.
const fallbackStyle = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 2,
    display: "flex", flexDirection: "column" } as const;

/** @internal A cooperating view can hold its reveal until the fallback has run. */
export const useSuspenseBoundary = context.use;

function failedMount(failure: Failure): UIElement {
    // Keep setup errors in the renderer's mount result so the owning view can roll back.
    return createNode("keyedList", { mount: () => failure });
}

/** Keep the fallback visible until the requested view and the minimum loading time are ready. */
export function Suspense(this: void, { minLoadingTime = 0, fallback, children }: SuspenseProps): UIElement {
    const scope = currentScope();
    if (scope === undefined) return failedMount(fail("<Suspense> requires a UI scope"));
    const owner = scope;
    if (!Number.isFinite(minLoadingTime) || minLoadingTime < 0) return failedMount(fail("Invalid Suspense minLoadingTime"));
    const shown = ref(false);
    let pending: Pending | undefined;
    let visible = false;

    function settle(entry: Pending) {
        if (pending !== entry || !entry.ready || !entry.elapsed) return;
        pending = undefined;
        const complete = owner.protect(entry.complete);
        owner.nextTick(() => { if (pending === undefined) shown.value = false; });
        return complete.ok ? undefined : complete;
    }

    const timer = owner.createRoutine([{ wait: minLoadingTime / 1000 }, () => {
        if (pending === undefined) return;
        pending.elapsed = true;
        return settle(pending);
    }]);

    function report(failure?: Failure) {
        if (failure !== undefined) owner.nextTick(() => failure);
    }

    function startTimer() {
        const entry = pending;
        if (entry === undefined || entry.elapsed) return;
        const started = timer.start();
        if (!started.ok) {
            report(started);
            entry.elapsed = true;
            report(settle(entry));
        }
    }

    function begin(complete: Pending["complete"]): Suspension {
        timer.cancel();
        const entry = { ready: false, elapsed: minLoadingTime === 0, complete };
        pending = entry;
        shown.value = true;
        if (visible) startTimer();
        return {
            ready: () => {
                entry.ready = true;
                report(settle(entry));
            },
            cancel: () => {
                if (pending !== entry) return;
                timer.cancel();
                pending = undefined;
                shown.value = false;
            },
        };
    }

    const content = context.run(begin, children, owner.protect);
    if (!content.ok) return failedMount(content);
    return <>{content.value}<div style={fallbackStyle} shown={shown}
        onShow={() => { visible = true; startTimer(); }} onHide={() => { visible = false; timer.cancel(); }}>{fallback}</div></>;
}
