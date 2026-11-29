import { createContext } from "../src/context";
import { createElement, Fragment, type UIElement, type UINode } from "../src/elements";
import { currentScope } from "../src/reactive-scope";
import { ref } from "../src/reactivity";
import { formatFailure } from "../src/result";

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

/** @internal A cooperating view can hold its reveal until the fallback has run. */
export const useSuspenseBoundary = context.use;

/** Keep the fallback visible until the requested view and the minimum loading time are ready. */
export function Suspense(this: void, { minLoadingTime = 0, fallback, children }: SuspenseProps): UIElement {
    const owner = currentScope();
    if (owner === undefined) throw new Error("<Suspense> requires a UI scope");
    if (!Number.isFinite(minLoadingTime) || minLoadingTime < 0) throw new Error("Invalid Suspense minLoadingTime");
    const shown = ref(false);
    let pending: Pending | undefined;
    let visible = false;

    function settle(entry: Pending) {
        if (pending !== entry || !entry.ready || !entry.elapsed) return;
        pending = undefined;
        const complete = owner!.protect(entry.complete);
        owner!.nextTick(() => { if (pending === undefined) shown.value = false; });
        return complete.ok ? undefined : complete;
    }

    const timer = owner.createRoutine([{ wait: minLoadingTime / 1000 }, () => {
        if (pending === undefined) return;
        pending.elapsed = true;
        return settle(pending);
    }]);

    function startTimer() {
        if (pending === undefined || pending.elapsed) return;
        const started = timer.start();
        if (!started.ok) throw new Error(formatFailure(started));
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
                const failure = settle(entry);
                if (failure !== undefined) throw new Error(formatFailure(failure));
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
    if (!content.ok) throw new Error(formatFailure(content));
    return <>{content.value}<div style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 2 }} shown={shown}
        onShow={() => { visible = true; startTimer(); }} onHide={() => { visible = false; timer.cancel(); }}>{fallback}</div></>;
}
