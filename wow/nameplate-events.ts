import { ownedArray, ownedWeakMap, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { canWriteRegion } from "./frame-access";
import { captureFrameEvents, restoreFrameEvents, type FrameEventSnapshot, type FrameEventSource } from "./frame-events";
import type { Frame } from "./frames";
import { isSecret } from "./native";
import { protect } from "./protect";

type Source = Frame & FrameEventSource & { readonly unit?: string };
export interface PlateEventHold {
    frame?: Source;
    snapshot?: FrameEventSnapshot;
    nativeAuras?: boolean;
}

const known = ownedWeakMap<Source, OwnedReadonlyArray<string>>();

function keepTarget(event: string) {
    return event === "PLAYER_TARGET_CHANGED" || event === "PLAYER_SOFT_FRIEND_CHANGED" || event === "PLAYER_SOFT_ENEMY_CHANGED";
}

/** Snapshot only on transition to a complete replacement. An unreadable filter leaves stock events alone. */
export function holdPlateEvents(this: void, hold: PlateEventHold, frame: Source, catalog: OwnedReadonlyArray<string>, root: boolean,
    nativeAuras = false): Result<void> {
    const result = protect(() => {
        if (!canWriteRegion(frame)) return ok(undefined);
        if (hold.frame !== undefined && hold.frame !== frame) return fail("Blizzard changed the nameplate event source");
        if (hold.snapshot === undefined) {
            let names = known.get(frame);
            if (names === undefined) {
                // CompactUnitFrame rebinds unit and player events on acquire. Discover its other
                // registrations once per physical frame, never once per cast or unit token.
                const candidates = ownedArray<string>();
                for (const event of catalog) {
                    const [registered] = frame.IsEventRegistered(event);
                    if (isSecret(registered)) return ok(undefined);
                    if (registered === true || event.startsWith("UNIT_") || event.startsWith("PLAYER_")) candidates.push(event);
                }
                names = candidates;
                known.set(frame, candidates);
            }
            const captured = captureFrameEvents(frame, names);
            if (!captured.ok) return ok(undefined);
            hold.snapshot = captured.value;
            hold.frame = frame;
        }
        frame.UnregisterAllEvents();
        hold.nativeAuras = nativeAuras;
        if (!root) return ok(undefined);
        const retained = ownedArray<FrameEventSnapshot[number]>();
        for (const entry of hold.snapshot) {
            if (keepTarget(entry.event) || nativeAuras && (entry.event === "UNIT_AURA" || entry.event.startsWith("LOSS_OF_CONTROL_"))) {
                retained.push(entry);
            }
        }
        return restoreFrameEvents(frame, retained);
    });
    return result.ok ? result.value : result;
}

/** The pool rebinds unit events on acquire. Global subscriptions belong to the physical frame. */
export function releasePlateEvents(this: void, hold: PlateEventHold, owned: boolean, castUnit?: string): Result<void> {
    const { frame, snapshot } = hold;
    if (frame === undefined || snapshot === undefined) return ok(undefined);
    if (!canWriteRegion(frame)) return fail("Cannot restore Blizzard nameplate events in combat");
    // CastingBarMixin:SetUnit owns PLAYER_ENTERING_WORLD too. SetUnit(nil) can
    // run before the parent releases its unit, or the bar may already be reused.
    const sameOwner = owned && (castUnit === undefined || (!isSecret(frame.unit) && frame.unit === castUnit));
    let restore = snapshot;
    if (!sameOwner) {
        const globals = ownedArray<FrameEventSnapshot[number]>();
        for (const entry of snapshot) {
            if (entry.first !== undefined || (castUnit !== undefined && entry.event === "PLAYER_ENTERING_WORLD")) continue;
            const registered = protect(() => {
                const [active] = frame.IsEventRegistered(entry.event);
                return !isSecret(active) && active !== true;
            });
            if (!registered.ok) return registered;
            if (registered.value) globals.push(entry);
        }
        restore = globals;
    }
    const result = restoreFrameEvents(frame, restore);
    if (result.ok) {
        hold.nativeAuras = undefined;
        hold.frame = undefined;
        hold.snapshot = undefined;
    }
    return result;
}
