import { devBuild } from "../src/dev-build";
import { devWork } from "../src/dev-work";
import type { Cancel } from "../src";
import { ownedArray, type OwnedArray, type OwnedMap, type OwnedSet } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { EventApi, EventOptions, EventScope, WoWEvent, WoWEventMap } from "./contract";
import { createScopedEvents } from "./events";
import { createFrame, type Frame } from "./frames";
import { api, reveal } from "./native";
import { protectNative } from "./protect";

type Dispatch = (this: void, event: WoWEvent, ...payload: unknown[]) => void;

// SecureOnly FrameXML events. Keep the runtime check for callers with older declarations.
const secureOnlyEvents = new Set<string>([
    "COMBAT_LOG_APPLY_FILTER_SETTINGS", "COMBAT_LOG_MESSAGE", "COMBAT_LOG_REFILTER_ENTRIES",
    "UNIT_PING_PIN_ADDED", "UNIT_PING_PIN_REMOVED",
]);

export type EventDispatcherFrame = Pick<Frame, "IsEventRegistered" | "UnregisterEvent"> & {
    RegisterEvent(this: object, event: WoWEvent): boolean;
    RegisterUnitEvent(this: object, event: WoWEvent, ...units: string[]): boolean;
    SetScript(this: object, script: "OnEvent", handler: (this: void, frame: EventDispatcherFrame,
        event: WoWEvent, ...payload: unknown[]) => void): void;
};

export interface EventDispatchTiming {
    /** Restrict the measured deliveries by their registered event names. */
    readonly events?: Readonly<Partial<Record<WoWEvent, true>>>;
    /** Return a timestamp to measure a delivery, or undefined to leave it unmeasured. */
    begin?(this: void, event: WoWEvent): number | undefined;
    end(this: void, event: WoWEvent, startedAt: number): void;
}

interface Listener {
    dispatch?: Dispatch;
}

interface Listeners {
    active: OwnedSet<Listener>;
    snapshot?: OwnedArray<Listener>;
}

interface Channel {
    frame: EventDispatcherFrame;
    listeners: OwnedMap<WoWEvent, Listeners>;
}

function nativeFailure(problem: unknown, fallback: string) {
    const reason = reveal(problem);
    return fail(typeof reason === "string" ? reason : fallback);
}

function report(problem: unknown) {
    protectNative(() => api.geterrorhandler()(problem));
}

function createChannel(makeFrame: (this: void) => EventDispatcherFrame, timing?: EventDispatchTiming,
    paint?: Dispatch): Result<Channel> {
    const listeners = new Map<WoWEvent, Listeners>() as OwnedMap<WoWEvent, Listeners>;
    const [success, frame] = protectNative(() => {
        const native = makeFrame();
        native.SetScript("OnEvent", (_, event, ...payload) => {
            const list = listeners.get(event);
            if (list === undefined || list.active.size === 0) return;
            // A nested delivery sees new subscriptions. The outer one keeps its
            // own order, skipping canceled listeners via their cleared dispatch.
            const delivery = list.snapshot ??= [...list.active] as OwnedArray<Listener>;
            const begin = timing?.begin;
            let startedAt: number | undefined;
            if (begin !== undefined && (timing?.events === undefined || timing.events[event] === true)) {
                const [measured, start] = protectNative(begin, event);
                if (measured) startedAt = start;
            }
            if (devBuild) devWork()?.event(event);
            for (const listener of delivery) {
                const dispatch = listener.dispatch;
                if (dispatch !== undefined) {
                    if (devBuild) devWork()?.count("listeners");
                    const [delivered, problem] = protectNative(dispatch, event, ...payload);
                    if (!delivered) report(problem);
                }
            }
            // Finish after the addon's own login listeners. Zone changes use normal frame budgets.
            if (paint !== undefined && (event === "PLAYER_LOGIN" || event === "PLAYER_ENTERING_WORLD")) {
                const run = paint;
                if (event === "PLAYER_ENTERING_WORLD") paint = undefined;
                const [painted, problem] = protectNative(run, event, ...payload);
                if (!painted) report(problem);
            }
            if (devBuild) devWork()?.leave();
            if (timing !== undefined && startedAt !== undefined) protectNative(timing.end, event, startedAt);
        });
        return native;
    });
    return success ? ok({ frame, listeners }) : nativeFailure(frame, "Could not create a native event frame");
}

function unregister(channel: Channel, event: WoWEvent) {
    channel.listeners.delete(event);
    const [success, result] = protectNative(() => channel.frame.UnregisterEvent(event));
    if (!success) report(result);
    else if (reveal(result) !== true) report(`Could not unregister native event ${event}`);
}

function ensureListeners(channel: Channel, event: WoWEvent, units: OwnedArray<string>): Result<Listeners> {
    const existing = channel.listeners.get(event);
    if (existing !== undefined) return ok(existing);
    const { frame } = channel;
    const [success, result] = protectNative(() => {
        if (units.length === 0) return frame.RegisterEvent(event);
        return frame.RegisterUnitEvent(event, ...units);
    });
    if (!success || reveal(result) !== true) {
        // A native call can fail after installing its registration. This frame is exclusively ours.
        const [inspected, registered] = protectNative(() => {
            const [active] = frame.IsEventRegistered(event);
            return active;
        });
        if (inspected && reveal(registered) === true) unregister(channel, event);
        const reason = `Could not register native event ${event}`;
        return success ? fail(reason) : nativeFailure(result, reason);
    }
    const listeners: Listeners = { active: new Set<Listener>() as OwnedSet<Listener> };
    channel.listeners.set(event, listeners);
    return ok(listeners);
}

function groupUnits(options?: EventOptions): Result<OwnedArray<OwnedArray<string>>> {
    const units = (options?.units ?? (options?.unit === undefined ? undefined : [options.unit])) as OwnedArray<string> | undefined;
    if (units === undefined) return ok([ownedArray<string>()] as OwnedArray<OwnedArray<string>>);
    const seen = new Set<string>();
    for (const unit of units) {
        const token = reveal(unit);
        if (typeof token !== "string" || token === "") return fail("Event unit filters require nonempty readable unit tokens");
        seen.add(token.toLowerCase());
    }
    const sorted = [...seen].sort();
    const groups = ownedArray<OwnedArray<string>>();
    for (let i = 0; i < sorted.length; i += 2) groups.push(sorted.slice(i, i + 2) as OwnedArray<string>);
    return ok(groups);
}

/** Create once per host. Native unit delivery order is preserved within each frame.
 * Host profiling labels and coalesced payloads remain features of the legacy adapter.
 */
export function createEventDispatcher(this: void,
    makeFrame?: (this: void) => EventDispatcherFrame,
    timing?: EventDispatchTiming): EventApi {
    return createAddonDispatcher(makeFrame, timing);
}

/** @internal Only a dispatcher owned by startAddon participates in startup. */
export function createAddonDispatcher(this: void,
    makeFrame: (this: void) => EventDispatcherFrame = () => createFrame("Frame") as Frame & EventDispatcherFrame,
    timing?: EventDispatchTiming, paint?: Dispatch): EventApi {
    const channels = new Map<string, Channel>();
    return createScopedEvents(<E extends WoWEvent>(_owner: EventScope, event: E,
        handler: (this: void, event: E, ...payload: WoWEventMap[E]) => void, options?: EventOptions): Result<Cancel> => {
        if (secureOnlyEvents.has(event)) return fail(`Native event ${event} is reserved for secure UI`);
        if (options?.coalesce !== undefined) return fail("Native event subscriptions do not support coalescing");
        const groups = groupUnits(options);
        if (!groups.ok) return groups;

        const listener: Listener = { dispatch: handler as Dispatch };
        const subscriptions: { channel: Channel; list: Listeners }[] = [];
        function cancel() {
            listener.dispatch = undefined;
            for (const subscription of subscriptions) {
                const { channel, list } = subscription;
                list.active.delete(listener);
                list.snapshot = undefined;
                if (list.active.size === 0) unregister(channel, event);
            }
            subscriptions.length = 0;
        }
        for (const units of groups.value) {
            const key = units.length === 0 ? "" : `${units[0].length}:${units.join("")}`;
            let channel = channels.get(key);
            if (channel === undefined) {
                const created = createChannel(makeFrame, timing, key === "" ? paint : undefined);
                if (!created.ok) {
                    cancel();
                    return created;
                }
                channel = created.value;
                channels.set(key, channel);
            }
            const result = ensureListeners(channel, event, units);
            if (!result.ok) {
                cancel();
                return result;
            }
            subscriptions.push({ channel, list: result.value });
        }
        for (const { list } of subscriptions) {
            list.active.add(listener);
            list.snapshot = undefined;
        }
        return ok(cancel);
    });
}
