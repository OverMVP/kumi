import type { Cancel } from "../src";
import type { EventApi, EventOptions, EventScope, WoWEvent, WoWEventMap } from "./contract";

export type Subscribe = <E extends WoWEvent>(
    this: void, owner: EventScope, event: E, handler: (this: void, event: E, ...payload: WoWEventMap[E]) => void,
    options?: EventOptions,
) => Cancel;

export function createEvents(subscribe: Subscribe): EventApi {
    return {
        on: (scope, event, handler, options) => {
            if (!scope.isActive()) throw new Error("Cannot subscribe after the scope has been disposed");
            let active = true;
            let cancel: Cancel | undefined;
            const unlink = scope.onDispose(stop);
            function stop() {
                if (!active) return;
                active = false;
                unlink();
                cancel?.();
            }
            try {
                cancel = subscribe(scope, event, (_, ...payload) => {
                    if (active) handler(...payload);
                }, options);
                if (!active) cancel();
            } catch (error) {
                stop();
                throw error;
            }
            return stop;
        },
    };
}
