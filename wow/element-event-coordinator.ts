import type { ClickEvent } from "../src/elements";
import type { OwnedArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import type { EventApi } from "./contract";
import { readClickEvent } from "./element-click";
import { api, reveal } from "./native";
import { protectNative } from "./protect";
import type { SpecialWindowProxy } from "./special-window";

export interface ElementOutsideEntry {
    hit(this: void): boolean | undefined;
    ignoreOutside?: boolean;
    onClickOutside?(this: void, event: ClickEvent): void;
    onDismiss?(this: void, reason: "outside" | "escape"): void;
    layerKind?: "transient" | "window";
    dismissOn?: { outside?: boolean; escape?: boolean };
}

export interface ElementOutsideLease {
    setShown(this: void, shown: boolean): Result<void>;
    cancel(this: void): void;
}

export interface ElementEventCoordinator {
    readonly scope: RuntimeScope;
    watch(this: void, owner: RuntimeScope, entry: ElementOutsideEntry): Result<ElementOutsideLease>;
}

interface Watch {
    owner: RuntimeScope;
    entry: ElementOutsideEntry;
    shown: boolean;
    generation: number;
    detach?: (this: void) => boolean;
}

interface PressEntry {
    watch: Watch;
    generation: number;
    hit?: boolean;
}

function report(this: void, problem: unknown) {
    protectNative(() => api.geterrorhandler()(problem));
}

function attempt<Value>(run: (this: void) => Result<Value>, fallback: string): Result<Value> {
    const [ran, result] = protectNative(run);
    if (ran) return result;
    const reason = reveal(result);
    return fail(typeof reason === "string" ? reason : fallback);
}

export function createElementEventCoordinator(this: void, scope: RuntimeScope, events: EventApi,
    escape: Pick<SpecialWindowProxy, "setCloseHandler">): Result<ElementEventCoordinator> {
    const watchers = new Set<Watch>();
    const visible: Watch[] = [];
    let stopClicks: Cancel | undefined;
    let clickGeneration = 0;
    let armed: boolean | undefined = false;

    function current(watch: Watch) {
        return watchers.has(watch) && watch.owner.isActive() && scope.isActive();
    }

    function eligible({ watch, generation }: PressEntry) {
        return current(watch) && watch.shown && watch.generation === generation;
    }

    function topEscape() {
        for (let index = visible.length - 1; index >= 0; index--) {
            const watch = visible[index];
            if (watch.entry.onDismiss !== undefined && watch.entry.dismissOn?.escape !== false && current(watch)) return watch;
        }
    }

    function transient(entry: ElementOutsideEntry) {
        return entry.onDismiss !== undefined && entry.layerKind !== "window";
    }

    function readHit(this: void, entry: ElementOutsideEntry) {
        const [ran, result] = protectNative(entry.hit);
        if (!ran) {
            report(result);
            return;
        }
        const hit = reveal(result);
        if (typeof hit === "boolean") return hit;
    }

    function dismiss(this: void, watch: Watch, reason: "outside" | "escape") {
        const handler = watch.entry.onDismiss;
        if (handler === undefined) return;
        const [ran, problem] = protectNative(handler, reason);
        if (!ran) report(problem);
    }

    function press(this: void, raw: unknown) {
        const event = readClickEvent(raw);
        if (event === undefined || !scope.isActive()) return;
        const entries = visible.filter(({ entry }) => entry.ignoreOutside === true || entry.onClickOutside !== undefined || transient(entry))
            .map(watch => ({ watch, generation: watch.generation })) as OwnedArray<PressEntry>;
        for (const entry of entries) {
            if (eligible(entry)) entry.hit = readHit(entry.watch.entry);
        }
        if (entries.some(entry => entry.watch.entry.ignoreOutside === true && entry.hit !== false && eligible(entry))) return;
        for (const entry of entries) {
            const handler = entry.watch.entry.onClickOutside;
            if (handler === undefined || entry.hit !== false || !eligible(entry)) continue;
            const [ran, problem] = protectNative(handler, event);
            if (!ran) report(problem);
        }
        for (let index = entries.length - 1; index >= 0; index--) {
            const entry = entries[index];
            if (!transient(entry.watch.entry) || !eligible(entry)) continue;
            if (entry.hit !== false || entry.watch.entry.dismissOn?.outside === false) break;
            dismiss(entry.watch, "outside");
        }
    }

    function onEscape(this: void) {
        if (armed !== true || !scope.isActive()) return;
        // The native special-window proxy consumes its handler on Hide.
        armed = false;
        const top = topEscape();
        if (top !== undefined) dismiss(top, "escape");
        if (scope.isActive()) {
            const result = synchronize();
            if (!result.ok) report(result.reason);
        }
    }

    function arm(this: void, desired: boolean): Result<void> {
        if (armed === desired) return ok(undefined);
        const result = attempt(() => escape.setCloseHandler(desired ? onEscape : undefined), "Cannot update element Escape handling");
        armed = result.ok ? desired : undefined;
        return result;
    }

    function releaseClicks(this: void) {
        ++clickGeneration;
        const cancel = stopClicks;
        stopClicks = undefined;
        if (cancel === undefined) return;
        const [ran, problem] = protectNative(cancel);
        if (!ran) report(problem);
    }

    function synchronize(this: void): Result<void> {
        const listening = visible.some(({ entry }) => entry.onClickOutside !== undefined || (transient(entry) && entry.dismissOn?.outside !== false));
        if (!listening) releaseClicks();
        else if (stopClicks === undefined) {
            const ticket = ++clickGeneration;
            const subscribed = attempt(() => events.on(scope, "GLOBAL_MOUSE_DOWN", raw => {
                if (ticket === clickGeneration) press(raw);
            }, { label: "Element outside clicks" }), "Cannot listen for element outside clicks");
            if (!subscribed.ok) return subscribed;
            stopClicks = subscribed.value;
        }
        return arm(topEscape() !== undefined);
    }

    function changeShown(watch: Watch, shown: boolean) {
        if (watch.shown === shown) return;
        watch.shown = shown;
        ++watch.generation;
        if (shown) visible.push(watch);
        else {
            const index = visible.indexOf(watch);
            if (index >= 0) visible.splice(index, 1);
        }
    }

    function retire(watch: Watch) {
        if (!watchers.delete(watch)) return false;
        changeShown(watch, false);
        watch.detach?.();
        watch.detach = undefined;
        return true;
    }

    function watch(this: void, owner: RuntimeScope, entry: ElementOutsideEntry): Result<ElementOutsideLease> {
        if (!scope.isActive() || !owner.isActive()) return fail("Element outside watching requires active scopes");
        const state: Watch = { owner, entry, shown: false, generation: 0 };
        function cancel(this: void) {
            if (!retire(state) || !scope.isActive()) return;
            const result = synchronize();
            if (!result.ok) report(result.reason);
        }

        function setShown(this: void, shown: boolean): Result<void> {
            if (!current(state)) return fail("Element outside lease is no longer active");
            const previous = state.shown;
            changeShown(state, shown);
            const result = synchronize();
            if (!result.ok && shown && !previous) {
                changeShown(state, false);
                const restored = synchronize();
                if (!restored.ok) report(restored.reason);
            }
            return result;
        }

        const registered = owner.onDispose(cancel);
        if (!registered.ok) return registered;
        state.detach = registered.value;
        watchers.add(state);
        return ok({ setShown, cancel });
    }

    const cleanup = scope.onDispose(() => {
        for (const state of [...watchers]) retire(state);
        releaseClicks();
        arm(false);
    });
    return cleanup.ok ? ok({ scope, watch }) : cleanup;
}
