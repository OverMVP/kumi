import type { Cancel } from "../src";
import { fail, ok, type Result } from "../src/result";
import type { EventApi, EventOptions, EventScope, WoWEvent, WoWEventMap } from "./contract";
import { protect } from "./protect";

export type Subscribe = <E extends WoWEvent>(
    this: void, owner: EventScope, event: E, handler: (this: void, event: E, ...payload: WoWEventMap[E]) => void,
    options?: EventOptions,
) => Cancel;

type ScopedSubscribe = <E extends WoWEvent>(
    this: void, owner: EventScope, event: E, handler: (this: void, event: E, ...payload: WoWEventMap[E]) => void,
    options?: EventOptions,
) => Result<Cancel>;

export function createScopedEvents(subscribe: ScopedSubscribe): EventApi {
    return {
        on: (scope, event, handler, options) => {
            if (!scope.isActive()) return fail("Cannot subscribe after the scope has been disposed");
            let active = true;
            let cancel: Cancel | undefined;
            const subscription = scope.onDispose(stop);
            if (!subscription.ok) return subscription;
            const unlink = subscription.value;
            function stop() {
                if (!active) return;
                active = false;
                unlink();
                cancel?.();
            }
            const result = subscribe(scope, event, (_, ...payload) => {
                if (active) handler(...payload);
            }, options);
            if (!result.ok) {
                stop();
                return result;
            }
            cancel = result.value;
            if (!active) {
                const canceled = protect(cancel);
                if (!canceled.ok) return canceled;
            }
            return ok(stop);
        },
    };
}

export function createEvents(subscribe: Subscribe): EventApi {
    return createScopedEvents((owner, event, handler, options) => protect(() => subscribe(owner, event, handler, options)));
}
