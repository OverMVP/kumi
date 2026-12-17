import { currentScope, watch } from "../src/reactive-scope";
import { ref } from "../src/reactivity";
import type { RuntimeScope } from "../src/runtime";
import { readonly } from "../state/setup-store";
import type { WoWEventMap } from "./contract";
import { useEvent } from "./hooks";
import { clock } from "./clock";
import { supportsWoWEvent } from "./frame-events";
import { useUnitOwnerChange } from "./unit-owner";
import type { UnitModel } from "./unit";
import type { UnitCastInterrupter } from "./unit-cast";
import { reveal } from "./native";
import {
    type CastDisplay,
    castTimeMS,
    interruptedCast,
    presentCast,
    readCastDisplay,
    readCastIdentity,
    readCastLock,
    wasChannelInterrupted,
    type CastEventBarID,
    type CastEventGuid,
    type CastIdentity,
} from "./cast-display";

const unknownCast: CastIdentity = {};
const defaultFeedbackSeconds = 1.3;

function compareIdentity(left: CastIdentity, right: CastIdentity): "same" | "different" | "unknown" {
    const compareBars = left.barID !== undefined && right.barID !== undefined;
    const compareGuids = left.guid !== undefined && right.guid !== undefined;
    if ((compareBars && left.barID !== right.barID) || (compareGuids && left.guid !== right.guid)) return "different";
    return compareBars || compareGuids ? "same" : "unknown";
}

interface PendingStop {
    readonly revision: number;
    interruptedAt?: number;
    ended?: CastIdentity;
    interrupter?: UnitCastInterrupter;
}

/** A pooled view can retarget the controller. Pass undefined to inherit the current setup scope. */
export function createUnitCastController(
    this: void,
    owner: RuntimeScope | undefined,
    readUnit: (this: void) => string | undefined,
    isPlayer = false,
    feedbackSeconds = defaultFeedbackSeconds,
) {
    const activeScope = owner ?? currentScope();
    if (activeScope === undefined || !activeScope.isActive()) {
        throw new Error("createUnitCastController requires an active scope");
    }
    const scope = activeScope;
    const display = ref<CastDisplay | undefined>(undefined);
    const nativeFallback = ref(false);
    let active: CastIdentity = unknownCast;
    let knownInterruptible: boolean | undefined;
    let revision = 0;
    let pendingStop: PendingStop | undefined;
    let cancelFeedback: ((this: void) => void) | undefined;

    function cancelResult(this: void) {
        cancelFeedback?.();
        cancelFeedback = undefined;
    }

    function clear(this: void) {
        revision += 1;
        pendingStop = undefined;
        cancelResult();
        active = unknownCast;
        knownInterruptible = undefined;
        nativeFallback.value = false;
        display.value = undefined;
    }

    function refresh(this: void, event: CastIdentity, ended?: CastIdentity): boolean {
        const unit = readUnit();
        if (unit === undefined) return false;
        const next = readCastDisplay(unit);
        const identity = readCastIdentity(next?.cast.castGUID, next?.cast.castBarID);
        if (next === undefined || compareIdentity(identity, event) === "different") return false;
        if (ended !== undefined && compareIdentity(identity, ended) === "same") return false;
        const priorMatch = compareIdentity(active, identity);
        const sameCast =
            priorMatch === "same" || (priorMatch === "unknown" && compareIdentity(active, event) === "same");
        const previous = sameCast ? active : unknownCast;
        if (!sameCast) knownInterruptible = undefined;
        active = {
            guid: identity.guid ?? event.guid ?? previous.guid,
            barID: identity.barID ?? event.barID ?? previous.barID,
        };
        nativeFallback.value = false;
        display.value =
            knownInterruptible === undefined
                ? next
                : presentCast(next.cast, next.latency?.milliseconds, knownInterruptible);
        return true;
    }

    function start(this: void, event: CastIdentity, expectedCast = false) {
        if (readUnit() === undefined) return;
        cancelResult();
        nativeFallback.value = false;
        pendingStop = undefined;
        const expected = ++revision;
        if (refresh(event)) return;
        active = event;
        knownInterruptible = undefined;
        display.value = undefined;
        scope.nextTick(() => {
            if (expected === revision && !refresh(event) && expectedCast) nativeFallback.value = true;
        }, "Next tick / retry cast");
    }

    function finish(this: void, interruptedAt?: number, interrupter?: UnitCastInterrupter) {
        const prior = display.value;
        if (interruptedAt === undefined || prior?.kind !== "timed") {
            clear();
            return;
        }
        clear();
        if (feedbackSeconds <= 0) return;
        display.value = interruptedCast(prior.cast, interruptedAt, interrupter);
        cancelFeedback = clock(feedbackSeconds, () => {
            cancelFeedback = undefined;
            clear();
        });
    }

    function stop(this: void, event: CastIdentity, interrupted = false, interrupter?: UnitCastInterrupter) {
        if (readUnit() === undefined || display.value?.kind === "result") return;
        const match = compareIdentity(active, event);
        if (match === "different") return;
        const ended =
            match === "same" ? { guid: event.guid ?? active.guid, barID: event.barID ?? active.barID } : undefined;
        const hasInterrupter = !isPlayer && wasChannelInterrupted(interrupter);
        const interruptedAt = interrupted ? castTimeMS() : undefined;
        if (pendingStop?.revision === revision) {
            pendingStop.interruptedAt ??= interruptedAt;
            pendingStop.ended ??= ended;
            if (hasInterrupter) pendingStop.interrupter = interrupter;
            return;
        }
        const pending: PendingStop = {
            revision,
            interruptedAt,
            ended,
            interrupter: hasInterrupter ? interrupter : undefined,
        };
        pendingStop = pending;
        scope.nextTick(() => {
            if (pendingStop !== pending || pending.revision !== revision) return;
            pendingStop = undefined;
            // STOP and INTERRUPTED can arrive together. Reconcile once and keep the explicit feedback.
            // Keep a still-live incomparable cast. An explicit interrupt can be shown without IDs once the cast is gone.
            if ((isPlayer && pending.ended !== undefined) || !refresh(unknownCast, pending.ended))
                finish(pending.interruptedAt, pending.interrupter);
        }, "Next tick / reconcile cast stop");
    }

    function onStart(this: void, _unit: unknown, guid: CastEventGuid, _spell: unknown, id?: CastEventBarID) {
        // An event for a token that changed ownership only tells us to re-read the live cast.
        start(isPlayer ? readCastIdentity(guid, id) : unknownCast, true);
    }

    function onUpdate(this: void, _unit: unknown, guid: CastEventGuid, _spell: unknown, id?: CastEventBarID) {
        const event = isPlayer ? readCastIdentity(guid, id) : unknownCast;
        // Terminal reconciliation already samples the live cast before deciding what to show.
        if (
            pendingStop?.revision === revision ||
            display.value?.kind === "result" ||
            compareIdentity(active, event) === "different"
        )
            return;
        if (refresh(event)) revision += 1;
    }

    function onStop(this: void, _unit: unknown, guid: CastEventGuid, _spell: unknown, id?: CastEventBarID) {
        stop(readCastIdentity(guid, id));
    }

    function markInterruptible(this: void, interruptible: boolean) {
        if (pendingStop?.revision === revision || display.value?.kind === "result") return;
        if (!refresh(unknownCast)) return;
        const current = display.value;
        if (current?.kind !== "timed") return;
        const locked = readCastLock(current.cast);
        knownInterruptible = locked === undefined ? interruptible : !locked;
        display.value = presentCast(current.cast, current.latency?.milliseconds, knownInterruptible);
    }

    function expire(this: void, completed: CastDisplay) {
        if (display.value === completed && pendingStop?.revision !== revision) clear();
    }

    function enterWorld(this: void) {
        clear();
        refresh(unknownCast);
    }

    function retarget(this: void, nativeCastShown = false) {
        clear();
        start(unknownCast, nativeCastShown);
    }

    function seed(this: void) {
        const expected = revision;
        scope.nextTick(() => {
            if (revision === expected) enterWorld();
        }, "Next tick / seed cast");
    }

    scope.onDispose(clear);
    return {
        display: readonly(display),
        nativeFallback: readonly(nativeFallback),
        expire,
        clear,
        enterWorld,
        retarget,
        seed,
        onStart,
        onUpdate,
        onStop,
        stop,
        markInterruptible,
    };
}

export type CastController = ReturnType<typeof createUnitCastController>;
type SpellcastEvent = WoWEventMap["UNIT_SPELLCAST_START"];

/** Subscribe once, routing each event to the controller that currently owns its unit token. */
export function useUnitCastEvents(
    this: void,
    select: (this: void, unit: SpellcastEvent[0]) => CastController | undefined,
    unit?: string,
) {
    const unitEvents = unit === undefined ? undefined : { unit };
    const onStart = (token: SpellcastEvent[0], guid: CastEventGuid, spell: unknown, id?: CastEventBarID) =>
        select(token)?.onStart(token, guid, spell, id);
    const onUpdate = (token: SpellcastEvent[0], guid: CastEventGuid, spell: unknown, id?: CastEventBarID) =>
        select(token)?.onUpdate(token, guid, spell, id);
    const onStop = (token: SpellcastEvent[0], guid: CastEventGuid, spell: unknown, id?: CastEventBarID) =>
        select(token)?.onStop(token, guid, spell, id);
    useEvent("UNIT_SPELLCAST_START", onStart, unitEvents);
    useEvent("UNIT_SPELLCAST_CHANNEL_START", onStart, unitEvents);
    if (supportsWoWEvent("UNIT_SPELLCAST_EMPOWER_START")) useEvent("UNIT_SPELLCAST_EMPOWER_START", onStart, unitEvents);
    useEvent("UNIT_SPELLCAST_DELAYED", onUpdate, unitEvents);
    useEvent("UNIT_SPELLCAST_CHANNEL_UPDATE", onUpdate, unitEvents);
    if (supportsWoWEvent("UNIT_SPELLCAST_EMPOWER_UPDATE"))
        useEvent("UNIT_SPELLCAST_EMPOWER_UPDATE", onUpdate, unitEvents);
    useEvent("UNIT_SPELLCAST_STOP", onStop, unitEvents);
    useEvent("UNIT_SPELLCAST_FAILED", onStop, unitEvents);
    useEvent(
        "UNIT_SPELLCAST_INTERRUPTED",
        (token, guid, _spell, interrupter, id) => {
            select(token)?.stop(readCastIdentity(guid, id), true, interrupter);
        },
        unitEvents,
    );
    useEvent(
        "UNIT_SPELLCAST_CHANNEL_STOP",
        (token, guid, _spell, interrupter, id) => {
            select(token)?.stop(readCastIdentity(guid, id), wasChannelInterrupted(interrupter), interrupter);
        },
        unitEvents,
    );
    if (supportsWoWEvent("UNIT_SPELLCAST_EMPOWER_STOP")) {
        useEvent(
            "UNIT_SPELLCAST_EMPOWER_STOP",
            (token, guid, _spell, complete, interrupter, id) => {
                select(token)?.stop(
                    readCastIdentity(guid, id),
                    wasChannelInterrupted(interrupter, complete),
                    interrupter,
                );
            },
            unitEvents,
        );
    }
    if (unit !== "player") {
        useEvent(
            "UNIT_SPELLCAST_INTERRUPTIBLE",
            (token) => {
                select(token)?.markInterruptible(true);
            },
            unitEvents,
        );
        useEvent(
            "UNIT_SPELLCAST_NOT_INTERRUPTIBLE",
            (token) => {
                select(token)?.markInterruptible(false);
            },
            unitEvents,
        );
    }
}

export interface UnitCastBarOptions {
    enabled?(this: void): boolean;
    /** Time to keep the interruption result. Zero clears immediately. */
    readonly feedbackSeconds?: number;
}

/** One model per fixed unit. Pass an existing unit to share owner changes with its frame. */
export function useUnitCastBar(this: void, source: string | UnitModel, options?: UnitCastBarOptions) {
    const owner = typeof source === "string" ? undefined : source;
    const unit = typeof source === "string" ? source : source.token;
    let inWorld = true;
    const enabled = () => inWorld && owner?.visible.value !== false && options?.enabled?.() !== false;
    const cast = createUnitCastController(
        currentScope(),
        () => (enabled() ? unit : undefined),
        unit === "player",
        options?.feedbackSeconds,
    );
    if (owner === undefined) {
        useEvent("PLAYER_ENTERING_WORLD", () => {
            inWorld = true;
            cast.enterWorld();
        });
        useEvent("PLAYER_LEAVING_WORLD", () => {
            inWorld = false;
            cast.clear();
        });
        useUnitOwnerChange(unit, () => cast.retarget(), cast.clear);
        if (options?.enabled !== undefined) watch(options.enabled, () => cast.retarget());
    } else {
        watch(
            () => (enabled() ? owner.revision.value : undefined),
            () => cast.retarget(),
        );
    }
    cast.seed();
    if (unit === "player")
        useEvent("PLAYER_SPECIALIZATION_CHANGED", (changed) => {
            if (reveal(changed) === unit) cast.enterWorld();
        });
    useUnitCastEvents(() => cast, unit);
    return { display: cast.display, expire: cast.expire };
}
