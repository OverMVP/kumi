import { ownedArray, ownedMap, ownedSet, type OwnedMap, type OwnedSet, type OwnedReadonlyArray, type RuntimeScope } from "@kumi/core";
import {
    frameDriver, readLuaHeapKib, readPreciseTimeMs, setDevViewTiming, type AddonStartOptions, type EventApi, type EventDispatchTiming, type WoWEvent,
} from "@kumi/wow";
import type { CaptureTiming, FrameTimingContext, TimedWork } from "./types";
import { notableEventNames, rateEventNames, type createTimeline } from "./timeline";
import { createWorkTrace } from "./work";
import { observeWork } from "../src/dev-work";

const capacity = 192;
const detailLimit = 8;
const nearbyMs = 1000;
const lootEvents = ownedArray<WoWEvent>([
    "LOOT_READY", "LOOT_OPENED", "LOOT_SLOT_CLEARED", "LOOT_CLOSED", "CHAT_MSG_LOOT", "ITEM_PUSH",
    "BAG_UPDATE_DELAYED", "PLAYER_MONEY",
]);
const captureEvents: Partial<Record<WoWEvent, true>> = {
    PLAYER_LOGIN: true, PLAYER_ENTERING_WORLD: true, PLAYER_REGEN_DISABLED: true, PLAYER_REGEN_ENABLED: true,
};
for (const event of lootEvents) captureEvents[event] = true;
const measured: Partial<Record<WoWEvent, true>> = { ...captureEvents };
// How many sources want each event measured: the capture, the live monitor and a trace.
const wanted: Partial<Record<WoWEvent, number>> = {};
for (const event of lootEvents) wanted[event] = 1;
for (const event of ownedArray<WoWEvent>(["PLAYER_LOGIN", "PLAYER_ENTERING_WORLD", "PLAYER_REGEN_DISABLED", "PLAYER_REGEN_ENABLED"])) wanted[event] = 1;
const liveEvents = ownedArray<WoWEvent>([
    "ADDON_RESTRICTION_STATE_CHANGED", "BAG_UPDATE", "NAME_PLATE_UNIT_ADDED", "NAME_PLATE_UNIT_REMOVED", "PLAYER_TARGET_CHANGED",
    "UNIT_AURA", "UNIT_FLAGS", "UNIT_HEALTH", "UNIT_THREAT_LIST_UPDATE", "UNIT_THREAT_SITUATION_UPDATE",
]);
type LiveObserver = (this: void, kind: TimedWork["kind"], label: string, ms: number) => void;
type TraceTimeline = ReturnType<typeof createTimeline>;
const notable: Partial<Record<WoWEvent, true>> = {};
for (const event of notableEventNames) notable[event] = true;

const samples = ownedArray<{ kind: TimedWork["kind"]; label: string; atMs: number; durationMs: number }>();
for (let index = 0; index < capacity; index++) samples.push({ kind: "event", label: "", atMs: 0, durationMs: 0 });
const startupPhases = ownedArray<TimedWork>();
const mostExpensive = ownedArray<TimedWork>();
let write = 0;
let count = 0;
let active = false;
let startup = false;
let startedAt = 0;
let dispatch: EventApi | undefined;
let live: LiveObserver | undefined;
let liveOn = false;
let trace: TraceTimeline | undefined;

const driver: NonNullable<AddonStartOptions["driver"]> = {
    start: frameDriver.start,
    nowMs: readPreciseTimeMs,
    inCombat: frameDriver.inCombat,
    remainingMs: frameDriver.remainingMs,
};

function copy(sample: TimedWork): TimedWork {
    return { kind: sample.kind, label: sample.label, atMs: sample.atMs, durationMs: sample.durationMs };
}

function trackExpensive(sample: TimedWork) {
    if (sample.durationMs < 0.5) return;
    if (mostExpensive.length < detailLimit) {
        mostExpensive.push(copy(sample));
        return;
    }
    let smallest = 0;
    for (let index = 1; index < mostExpensive.length; index++) {
        if (mostExpensive[index]!.durationMs < mostExpensive[smallest]!.durationMs) smallest = index;
    }
    if (sample.durationMs > mostExpensive[smallest]!.durationMs) mostExpensive[smallest] = copy(sample);
}

function record(kind: TimedWork["kind"], label: string, at: number, durationMs: number) {
    const sample = samples[write]!;
    sample.kind = kind;
    sample.label = label;
    sample.atMs = at - startedAt;
    sample.durationMs = durationMs;
    write = (write + 1) % capacity;
    count = Math.min(capacity, count + 1);
    trackExpensive(sample);
    if (startup && kind === "startup") startupPhases.push(copy(sample));
}

function onJob(this: void, label: string, durationMs: number) {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    live?.("job", label, durationMs);
    trace?.span("job", readPreciseTimeMs() - durationMs, label, durationMs, "", readLuaHeapKib());
    if (!active || durationMs < 0.25) return;
    const at = readPreciseTimeMs() - durationMs;
    if (at >= startedAt) record("job", label, at, durationMs);
}

const eventTiming: EventDispatchTiming = {
    events: measured,
    end: (event, at) => {
        const durationMs = readPreciseTimeMs() - at;
        if (!Number.isFinite(durationMs) || durationMs < 0) return;
        live?.("event", event, durationMs);
        if (trace !== undefined) {
            trace.rate(event, at);
            trace.cost("event", event, durationMs);
            if (notable[event] === true || durationMs >= 0.5) trace.span("event", at, event, durationMs, "", readLuaHeapKib());
        }
        if (active && captureEvents[event] === true && at >= startedAt) record("event", event, at, durationMs);
    },
};

function syncTiming() {
    const enabled = active || live !== undefined || trace !== undefined;
    eventTiming.begin = enabled ? readPreciseTimeMs : undefined;
    driver.onJob = enabled ? onJob : undefined;
}

function want(this: void, events: OwnedReadonlyArray<WoWEvent>, change: number) {
    for (const event of events) {
        const count = (wanted[event] ?? 0) + change;
        wanted[event] = count;
        measured[event] = count > 0 ? true : undefined;
    }
}

function watchLive(this: void, next?: LiveObserver) {
    live = next;
    if (next !== undefined && !liveOn) {
        liveOn = true;
        want(liveEvents, 1);
    } else if (next === undefined && liveOn) {
        liveOn = false;
        want(liveEvents, -1);
    }
    syncTiming();
}

// Inputs are hints, not dependencies. A write can be a no-op, and the scheduler may split a batch.
const inputs = ownedMap<string, { slots: OwnedSet<number>; kinds: OwnedMap<string, number> }>();
function onViewInput(this: void, view: string, slot: number, kind: string) {
    let pending = inputs.get(view);
    if (pending === undefined) {
        pending = { slots: ownedSet<number>(), kinds: ownedMap<string, number>() };
        inputs.set(view, pending);
    }
    pending.slots.add(slot);
    pending.kinds.set(kind, (pending.kinds.get(kind) ?? 0) + 1);
}

function onViewJob(this: void, name: string, ms: number, steps?: number, view?: string) {
    trace?.cost("view", name, ms);
    const pending = view === undefined ? undefined : inputs.get(view);
    if (ms >= 2 && trace !== undefined) {
        let detail = name + " " + String(Math.round(ms * 10) / 10);
        if (steps !== undefined) detail += " steps=" + String(steps);
        if (pending !== undefined && pending.slots.size > 0) {
            detail += " inputSlots=" + String(pending.slots.size);
            for (const [kind, count] of pending.kinds) detail += " " + kind + "=" + String(count);
        }
        trace.span("mark", readPreciseTimeMs(), "inside", 0, detail);
    }
    if (pending !== undefined && pending.slots.size > 0) {
        pending.slots.clear();
        pending.kinds.clear();
    }
}

let work: ReturnType<typeof createWorkTrace> | undefined;
/** Record scheduler jobs and event deliveries into a trace timeline until `traceOff`. */
function traceOn(this: void, timeline: TraceTimeline) {
    if (trace === undefined) {
        want(rateEventNames, 1);
        want(notableEventNames, 1);
    }
    trace = timeline;
    work = createWorkTrace();
    observeWork(work.observer);
    inputs.clear();
    setDevViewTiming(onViewJob, onViewInput);
    syncTiming();
}

function traceOff(this: void) {
    if (trace === undefined) return;
    trace = undefined;
    observeWork();
    work = undefined;
    setDevViewTiming();
    inputs.clear();
    want(rateEventNames, -1);
    want(notableEventNames, -1);
    syncTiming();
}

function start(this: void, auto = false): number {
    active = true;
    startup = auto;
    startedAt = readPreciseTimeMs();
    count = 0;
    write = 0;
    mostExpensive.length = 0;
    if (auto) startupPhases.length = 0;
    syncTiming();
    return startedAt;
}

function stop(this: void) {
    active = false;
    startup = false;
    syncTiming();
}

function measureStartup<Value>(this: void, label: string, run: (this: void) => Value): Value {
    if (!active || !startup) return run();
    const at = readPreciseTimeMs();
    const value = run();
    record("startup", label, at, readPreciseTimeMs() - at);
    return value;
}

function describeFrame(this: void, at: number, durationMs: number): FrameTimingContext {
    const atMs = at - startedAt;
    const work = ownedArray<TimedWork>();
    const events = ownedArray<TimedWork>();
    for (let offset = 1; offset <= count; offset++) {
        const sample = samples[(write + capacity - offset) % capacity]!;
        const endedAt = sample.atMs + sample.durationMs;
        if (sample.kind === "event" && endedAt >= atMs - nearbyMs && events.length < detailLimit) events.push(copy(sample));
        if (endedAt >= atMs - durationMs && sample.durationMs >= 0.25) work.push(copy(sample));
    }
    work.sort((left, right) => right.durationMs - left.durationMs);
    if (work.length > detailLimit) work.length = detailLimit;
    return { work, events };
}

function summarize(this: void, includeStartup: boolean): CaptureTiming {
    const events = ownedArray<TimedWork>();
    for (let offset = 1; offset <= count && events.length < detailLimit; offset++) {
        const sample = samples[(write + capacity - offset) % capacity]!;
        if (sample.kind === "event") events.push(copy(sample));
    }
    const expensive = ownedArray<TimedWork>();
    for (const sample of mostExpensive) expensive.push(sample);
    expensive.sort((left, right) => right.durationMs - left.durationMs);
    return { expensive, events, startup: includeStartup ? startupPhases : undefined };
}

function connect(this: void, events: EventApi) {
    dispatch = events;
}

function listenForLoot(this: void, scope: RuntimeScope) {
    const events = dispatch;
    if (events === undefined) return;
    for (const event of lootEvents) events.on(scope, event, () => undefined);
}

export const devTrace = {
    work: () => work?.snapshot() ?? ownedArray<string>(),
    driver,
    eventTiming,
    measureStartup,
    describeFrame,
    connect,
    listenForLoot,
    watchLive,
    traceOn,
    traceOff,
    start,
    stop,
    beginStartup: () => start(true),
    startupOrigin: () => startedAt,
    summarize,
};
