import { ownedArray, ownedMap, type OwnedArray, type OwnedReadonlyArray, type OwnedReadonlyMap } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { rawField } from "./lua-table";
import { api, isSecret, type LuaMultiReturn, type SecretValue } from "./native";
import { protect } from "./protect";

export interface FrameEventSource {
    IsEventRegistered(this: object, event: string): LuaMultiReturn<[boolean | SecretValue<boolean> | undefined, unknown?, unknown?, unknown?]>;
    RegisterEvent(this: object, event: string): boolean | undefined;
    RegisterUnitEvent(this: object, event: string, first: string, second?: string): boolean | undefined;
    UnregisterEvent(this: object, event: string): boolean | void;
}

interface Subscription {
    readonly event: string;
    readonly first?: string;
    readonly second?: string;
}

interface RestrictedSubscription {
    readonly restricted: string;
}

export type FrameEventSnapshot = OwnedReadonlyArray<Subscription>;

interface FrameEventCapture {
    readonly events: FrameEventSnapshot;
    readonly complete: boolean;
}

const absentSubscription = ok(undefined);

/** Check optional events on clients that expose an event registry. */
export function supportsWoWEvent(this: void, event: string): boolean {
    const events = api.C_EventUtils;
    return events === undefined || typeof events.IsEventValid !== "function" || events.IsEventValid(event);
}

/** Keep the requested event names the current client supports. */
export function supportedFrameEvents(this: void, events: readonly string[]): OwnedReadonlyArray<string> {
    const supported = ownedArray<string>();
    for (const event of events as OwnedReadonlyArray<string>) if (supportsWoWEvent(event)) supported.push(event);
    return supported;
}

/** Narrow a catalog to events registered by each frame. Unavailable or unreadable enumeration requires a direct scan. */
export function indexFrameEvents<Source extends FrameEventSource>(
    this: void, frames: OwnedReadonlyArray<Source>, events: OwnedReadonlyArray<string>,
): OwnedReadonlyMap<Source, OwnedReadonlyArray<string>> | undefined {
    const list = rawField<(this: void, event: string) => LuaMultiReturn<Source[]>>(api, "GetFramesRegisteredForEvent");
    if (typeof list !== "function" || frames.length < 2) return;
    const indexed = protect(() => {
        const byFrame = ownedMap<Source, OwnedArray<string>>();
        for (const frame of frames) byFrame.set(frame, ownedArray<string>());
        for (const event of events) {
            for (const frame of [...list(event)]) {
                if (isSecret(frame)) return;
                byFrame.get(frame)?.push(event);
            }
        }
        return byFrame;
    });
    return indexed.ok ? indexed.value : undefined;
}

function readSubscription(frame: FrameEventSource, event: string): Result<Subscription | RestrictedSubscription | undefined> {
    const [registered, first, second, extra] = frame.IsEventRegistered(event);
    if (isSecret(registered)) return ok({ restricted: "Frame subscription is restricted for " + event });
    // Some Forever event queries return no values for an absent registration.
    if (registered === undefined || registered === false) return absentSubscription;
    if (registered !== true) return fail("Cannot read frame subscription for " + event);
    if (isSecret(first) || isSecret(second) || isSecret(extra)) {
        return ok({ restricted: "Frame event filters are restricted for " + event });
    }
    if (extra !== undefined || first !== undefined && typeof first !== "string"
        || second !== undefined && (typeof second !== "string" || first === undefined)) {
        return fail("Cannot preserve frame event filters for " + event);
    }
    return ok({ event, first, second });
}

function collectFrameEvents(frame: FrameEventSource, events: OwnedReadonlyArray<string>, allowRestricted: boolean): Result<FrameEventCapture> {
    const captured = protect(() => {
        const subscriptions = ownedArray<Subscription>();
        let complete = true;
        for (const event of events) {
            const current = readSubscription(frame, event);
            if (!current.ok) return current;
            const reading = current.value;
            if (reading === undefined) continue;
            if ("restricted" in reading) {
                if (!allowRestricted) return fail(reading.restricted);
                complete = false;
            } else subscriptions.push(reading);
        }
        return ok({ events: subscriptions, complete });
    });
    return captured.ok ? captured.value : captured;
}

/** Capture all requested native subscriptions with their original unit filters. */
export function captureFrameEvents(this: void, frame: FrameEventSource, events: OwnedReadonlyArray<string>): Result<FrameEventSnapshot> {
    const captured = collectFrameEvents(frame, events, false);
    return captured.ok ? ok(captured.value.events) : captured;
}

/** Capture reversible registrations and indicate whether a bulk removal would discard unknown data. */
export function captureReadableFrameEvents(this: void, frame: FrameEventSource, events: OwnedReadonlyArray<string>): Result<FrameEventCapture> {
    return collectFrameEvents(frame, events, true);
}

function readKnownSubscription(frame: FrameEventSource, event: string): Result<Subscription | undefined> {
    const current = readSubscription(frame, event);
    if (!current.ok) return current;
    const reading = current.value;
    return reading !== undefined && "restricted" in reading ? fail(reading.restricted) : ok(reading);
}

function verifyRemoved(frame: FrameEventSource, saved: FrameEventSnapshot): Result<void> {
    for (const { event } of saved) {
        const current = readKnownSubscription(frame, event);
        if (!current.ok) return current;
        if (current.value !== undefined) return fail("Cannot unregister frame event " + event);
    }
    return ok(undefined);
}

/** Confirm that none of the captured subscriptions are still registered. */
export function verifyFrameEventsRemoved(this: void, frame: FrameEventSource, saved: FrameEventSnapshot): Result<void> {
    const verified = protect(() => verifyRemoved(frame, saved));
    return verified.ok ? verified.value : verified;
}

/** Unregister only the subscriptions in a previously recorded snapshot. */
export function removeCapturedFrameEvents(this: void, frame: FrameEventSource, saved: FrameEventSnapshot): Result<void> {
    const removed = protect(() => {
        for (const { event } of saved) frame.UnregisterEvent(event);
        return verifyRemoved(frame, saved);
    });
    return removed.ok ? removed.value : removed;
}

function matches(current: Subscription | undefined, saved: Subscription): boolean {
    return current !== undefined && current.first === saved.first && current.second === saved.second;
}

function restoreSubscription(frame: FrameEventSource, saved: Subscription): Result<void> {
    const { event, first, second } = saved;
    const current = readKnownSubscription(frame, event);
    if (!current.ok) return current;
    if (matches(current.value, saved)) return ok(undefined);
    if (current.value !== undefined) frame.UnregisterEvent(event);
    if (first === undefined) frame.RegisterEvent(event);
    else if (second === undefined) frame.RegisterUnitEvent(event, first);
    else frame.RegisterUnitEvent(event, first, second);
    const restored = readKnownSubscription(frame, event);
    if (!restored.ok) return restored;
    return matches(restored.value, saved) ? ok(undefined) : fail("Cannot restore frame event " + event);
}

/** Restore captured registrations with their original unit filters and verify the result. */
export function restoreFrameEvents(this: void, frame: FrameEventSource, saved: FrameEventSnapshot): Result<void> {
    const restored = protect(() => {
        for (const subscription of saved) {
            const registration = restoreSubscription(frame, subscription);
            if (!registration.ok) return registration;
        }
        return ok(undefined);
    });
    return restored.ok ? restored.value : restored;
}
