import type { RuntimeScope } from "../src";
import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { captureReadableFrameEvents, removeCapturedFrameEvents, restoreFrameEvents, supportedFrameEvents, type FrameEventSnapshot } from "./frame-events";
import { holdPlateEvents, releasePlateEvents, type PlateEventHold } from "./nameplate-events";
import type { Frame } from "./frames";
import { isSecret, reveal } from "./native";
import { nameplateOwnership, sameNameplateHost,
    type NameplateAttachment, type NativeNameplate, type PaintRegion, type StockAnimation, type StockPlate } from "./nameplate-host";
import { holdNameplateRoot, type NameplateAlphaLayer, type NameplateRootPaint } from "./nameplate-root-paint";
import { parkPlateChildren, reclaimPlateChildren, restoreNameplateWork, suspendNameplateWork, type NameplateStockWork, type ParkedPlateChildren } from "./nameplate-stock-work";
import { protect } from "./protect";

interface PaintSnapshot { readonly region: PaintRegion; readonly alpha: number }
interface AnimationSnapshot { readonly animation: StockAnimation; readonly playing: boolean }
export type NameplatePaintLayer = "auras" | "control" | "cast";
interface ListPaint {
    snapshot?: OwnedReadonlyArray<PaintSnapshot>;
    muted?: true;
    restorePending?: true;
}
declare const takeoverBrand: unique symbol;

/** A stock takeover prepared by snapshotNameplate. */
export interface NameplateTakeover {
    readonly host: NativeNameplate;
    readonly [takeoverBrand]: true;
}

interface NameplateTakeoverState extends NameplateTakeover {
    root?: NameplateRootPaint;
    readonly catalog?: OwnedReadonlyArray<string>;
    readonly rootEvents: PlateEventHold;
    readonly castEvents: PlateEventHold;
    paint?: OwnedReadonlyArray<PaintSnapshot>;
    events?: FrameEventSnapshot;
    eventsPending?: true;
    animations?: OwnedReadonlyArray<AnimationSnapshot>;
    readonly auras: ListPaint;
    readonly control: ListPaint;
    readonly cast: ListPaint;
    readonly parked: ParkedPlateChildren;
    readonly auraWork: NameplateStockWork;
    readonly castWork: NameplateStockWork;
}

/** Check whether the existing stock hold still covers the current host and its readable regions. */
export function nameplateTakeoverMatches(this: void, saved: NameplateTakeover, current: NativeNameplate): boolean {
    const prior = saved.host;
    return sameNameplateHost(current, prior)
        && ((saved as NameplateTakeoverState).root !== undefined || ((current.health === undefined || current.health === prior.health)
            && (current.name === undefined || current.name === prior.name)
            && (current.bar === undefined || current.bar === prior.bar)));
}

/** Whether the stock subscriptions still need to be captured and removed. */
export function nameplateEventCapturePending(this: void, saved: NameplateTakeover): boolean {
    return (saved as NameplateTakeoverState).eventsPending === true;
}

/** Whether the named stock layer still needs its previous opacity restored. */
export function nameplateLayerRestorePending(this: void, saved: NameplateTakeover, kind: NameplatePaintLayer): boolean {
    return (saved as NameplateTakeoverState)[kind].restorePending === true;
}

// Health and identity are replaced. Keep the native aura, widget and cast drivers registered.
const replacedEvents = [
    "UNIT_HEALTH", "UNIT_MAXHEALTH", "UNIT_MAX_HEALTH_MODIFIERS_CHANGED", "UNIT_NAME_UPDATE", "UNIT_LEVEL",
    "UNIT_HEAL_PREDICTION", "UNIT_ABSORB_AMOUNT_CHANGED", "UNIT_HEAL_ABSORB_AMOUNT_CHANGED",
    "UNIT_THREAT_SITUATION_UPDATE", "UNIT_THREAT_LIST_UPDATE",
] as const;
let events: ReturnType<typeof supportedFrameEvents> | undefined;

function sameOwner(host: NativeNameplate): boolean {
    return nameplateOwnership(host) === true;
}

function readPaint(host: NativeNameplate): Result<OwnedReadonlyArray<PaintSnapshot>> {
    const regions = ownedArray<PaintRegion>();
    function add(raw?: PaintRegion) {
        const region = reveal(raw);
        if (region !== undefined) regions.push(region);
    }
    const { stock } = host;
    if (host.health === undefined || host.name === undefined) return fail("Blizzard health or name region is unavailable");
    regions.push(host.health, host.name);
    add(stock.RaidTargetFrame);
    add(stock.LevelFrame);
    add(stock.PlayerLevelDiffFrame);
    add(stock.ClassificationFrame);
    add(stock.aggroHighlightBase);
    add(stock.aggroHighlightAdditive);
    add(stock.aggroFlash);
    add(stock.selectionHighlight);
    return readOpacity(regions);
}

function readOpacity(regions: OwnedReadonlyArray<PaintRegion>): Result<OwnedReadonlyArray<PaintSnapshot>> {
    const saved = ownedArray<PaintSnapshot>();
    for (const region of regions) {
        const alpha = reveal(region.GetAlpha());
        if (typeof alpha !== "number") return fail("Blizzard nameplate opacity is restricted");
        saved.push({ region, alpha });
    }
    return ok(saved);
}

function restorePaint(paint: OwnedReadonlyArray<PaintSnapshot>, onlyMuted = false): Result<void> {
    let result: Result<void> = ok(undefined);
    for (const item of paint) {
        const restored = protect(() => {
            if (onlyMuted) {
                const current = reveal(item.region.GetAlpha());
                if (current === undefined) return false;
                if (current !== 0) return true;
            }
            item.region.SetAlpha(item.alpha);
            return reveal(item.region.GetAlpha()) === item.alpha;
        });
        if (!restored.ok || !restored.value) result = fail("Cannot restore Blizzard nameplate opacity");
    }
    return result;
}

function restoreListPaint(saved: ListPaint, onlyMuted = false): Result<void> {
    if (saved.snapshot === undefined) return ok(undefined);
    saved.muted = undefined;
    const result = restorePaint(saved.snapshot, onlyMuted);
    saved.restorePending = result.ok ? undefined : true;
    if (result.ok) saved.snapshot = undefined;
    return result;
}

function restoreLayer(saved: NameplateTakeoverState, kind: NameplatePaintLayer, owned: boolean, reused = false): Result<void> {
    const state = saved[kind];
    const events = kind === "cast" ? releasePlateEvents(saved.castEvents, owned, saved.host.unit)
        : owned && saved.rootEvents.nativeAuras === false && saved.catalog !== undefined
            ? holdPlateEvents(saved.rootEvents, saved.host.stock, saved.catalog, true, true) : ok(undefined);
    const paint = restoreListPaint(state, reused);
    const work = kind === "cast" ? restoreNameplateWork(saved.host.stock, "cast", saved.castWork, owned)
        : restoreNameplateWork(saved.host.stock, "auras", saved.auraWork, owned);
    const result = !events.ok ? events : paint.ok ? work : paint;
    state.restorePending = result.ok ? undefined : true;
    return result;
}

function layerRegions(stock: StockPlate, kind: NameplatePaintLayer): Result<OwnedReadonlyArray<PaintRegion>> {
    const regions = ownedArray<PaintRegion>();
    function add(region?: Frame): boolean {
        if (isSecret(region)) return false;
        if (region === undefined) return true;
        if (reveal(region.IsForbidden()) !== false) return false;
        regions.push(region);
        return true;
    }
    if (kind === "cast") {
        const container = stock.CastBarsContainer;
        if (isSecret(container) || !add(container ?? stock.castBar)) return fail("Blizzard nameplate cast region is restricted");
    } else {
        const auras = stock.AurasFrame;
        if (isSecret(auras)) return fail("Blizzard nameplate aura frame is restricted");
        const first = kind === "auras" ? auras?.BuffListFrame : auras?.CrowdControlListFrame;
        const second = kind === "auras" ? auras?.DebuffListFrame : auras?.LossOfControlFrame;
        if (!add(first) || !add(second)) return fail("Blizzard nameplate aura list is restricted");
        if (kind === "auras" && regions.length !== 2) return fail("Blizzard nameplate aura lists are unavailable");
    }
    return ok(regions);
}

/** Change the stock layer when the corresponding replacement is ready or goes away. */
export function muteNameplateLayer(this: void, takeover: NameplateTakeover, kind: NameplatePaintLayer, muted: boolean): Result<void> {
    const saved = takeover as NameplateTakeoverState;
    const result = protect(() => {
        const state = saved[kind];
        const owns = nameplateOwnership(saved.host);
        if (owns !== true) {
            if (owns === undefined && muted && state.muted === true) {
                state.restorePending = undefined;
                return ok(undefined);
            }
            if (owns === undefined && !muted && state.snapshot !== undefined) state.restorePending = true;
            return fail("Nameplate owner is unavailable for changing layer visibility");
        }
        if (!muted) return restoreLayer(saved, kind, true);
        let snapshot = state.snapshot;
        if (state.muted !== true || snapshot === undefined || snapshot.length === 0) {
            const previous = restoreLayer(saved, kind, true);
            if (!previous.ok) return previous;
            const regions = layerRegions(saved.host.stock, kind);
            if (!regions.ok) return regions;
            const paint = readOpacity(regions.value);
            if (!paint.ok) return paint;
            snapshot = paint.value;
            state.snapshot = snapshot;
        }
        const painted = protect(() => mutePaint(snapshot, state.muted));
        if (painted.ok && painted.value.ok) {
            state.muted = true;
            state.restorePending = undefined;
            if (kind === "cast") suspendNameplateWork(saved.host.stock, "cast", saved.castWork);
            else if (saved.auras.muted === true && saved.control.muted === true) {
                // RefreshAuras checks child IsShown flags and keeps the stock icons ready for a restricted fallback.
                suspendNameplateWork(saved.host.stock, "auras", saved.auraWork);
            }
            if (saved.catalog !== undefined && saved.root !== undefined) {
                const stock = saved.host.stock;
                let stopped: Result<void> = ok(undefined);
                if (kind === "cast") {
                    const cast = reveal(stock.castBar) ?? reveal(reveal(stock.CastBarsContainer)?.castBar);
                    if (cast !== undefined) stopped = holdPlateEvents(saved.castEvents, cast as StockPlate, saved.catalog, false);
                } else if (saved.auras.muted && saved.control.muted && saved.rootEvents.nativeAuras === true) {
                    stopped = holdPlateEvents(saved.rootEvents, stock, saved.catalog, true);
                }
                if (!stopped.ok) {
                    const rollback = restoreLayer(saved, kind, true);
                    return rollback.ok ? stopped : rollback;
                }
            }
            return painted.value;
        }
        const restored = restoreLayer(saved, kind, true);
        return restored.ok ? (painted.ok ? painted.value : painted) : restored;
    });
    return result.ok ? result.value : result;
}

function readAnimations(stock: StockPlate): Result<OwnedReadonlyArray<AnimationSnapshot>> {
    const groups = ownedArray<StockAnimation>();
    function add(raw?: StockAnimation) {
        const animation = reveal(raw);
        if (animation !== undefined) groups.push(animation);
    }
    add(stock.AggroHighlightFadeInAnim);
    add(stock.AggroHighlightFadeOutAnim);
    add(stock.AggroHighlightScrollAnim);
    add(stock.LoseAggroAnim);
    const saved = ownedArray<AnimationSnapshot>();
    for (const animation of groups) {
        const playing = reveal(animation.IsPlaying());
        if (typeof playing !== "boolean") return fail("Blizzard nameplate animation is restricted");
        saved.push({ animation, playing });
    }
    return ok(saved);
}

/** Release the stock paint hold and restore saved state for the current nameplate owner. */
export function restoreNameplate(this: void, takeover: NameplateTakeover): Result<void> {
    const saved = takeover as NameplateTakeoverState;
    const root = saved.root?.restore();
    const result = protect(() => {
        const { stock, unit } = saved.host;
        const stockUnit = stock.unit;
        const ownership = nameplateOwnership(saved.host);
        if (isSecret(stockUnit) || (stockUnit === unit && ownership === undefined)) return fail("Nameplate ownership is restricted");
        const owned = ownership === true;
        const reused = !owned && stockUnit !== undefined;
        const restoredRoot = releasePlateEvents(saved.rootEvents, owned);
        if (!restoredRoot.ok) return restoredRoot;
        const children = reclaimPlateChildren(stock, saved.parked);
        const cast = restoreLayer(saved, "cast", owned, reused);
        const auras = restoreLayer(saved, "auras", owned, reused);
        const control = restoreLayer(saved, "control", owned, reused);
        const paint = saved.paint === undefined ? ok(undefined) : restorePaint(saved.paint, reused);
        let failure = !children.ok ? children : !cast.ok ? cast : !auras.ok ? auras : !control.ok ? control : paint;
        if (owned && saved.animations !== undefined) for (const item of saved.animations) {
            if (item.playing && reveal(item.animation.IsPlaying()) === false) {
                const resumed = protect(() => item.animation.Play());
                if (!resumed.ok) failure = resumed;
            }
        }
        const events = owned && saved.events !== undefined ? restoreFrameEvents(stock, saved.events) : ok(undefined);
        return failure.ok ? events : failure;
    });
    return root?.ok === false ? root : result.ok ? result.value : result;
}

function mutePaint(paint: OwnedReadonlyArray<PaintSnapshot>, held?: true): Result<void> {
    for (const item of paint) {
        const current = protect(() => reveal(item.region.GetAlpha()));
        const alpha = current.ok ? current.value : undefined;
        if (alpha === 0 || (held === true && alpha === undefined)) continue;
        item.region.SetAlpha(0);
        if (reveal(item.region.GetAlpha()) !== 0) return fail("Cannot mute the Blizzard nameplate");
    }
    return ok(undefined);
}

function rootLayers(stock: StockPlate): Result<OwnedReadonlyArray<NameplateAlphaLayer>> {
    const layers = ownedArray<NameplateAlphaLayer>();
    function add(frame: NameplateAlphaLayer["frame"] | undefined, independent: boolean): boolean {
        if (isSecret(frame)) return false;
        if (frame !== undefined) layers.push({ frame, independent });
        return true;
    }
    const cast = stock.CastBarsContainer;
    if (isSecret(cast) || !add(cast ?? stock.castBar, true) || !add(stock.AurasFrame, true) || !add(stock.WidgetContainer, true)
        || !add(stock.SoftTargetFrame, true) || !add(stock.selectionHighlight, false)) return fail("Blizzard nameplate layer is secret");
    return ok(layers);
}

/** Prepare a stock takeover without hiding the stock visual yet. */
export function snapshotNameplate(this: void, host: NativeNameplate, attachment: NameplateAttachment, scope: RuntimeScope | undefined,
    lost: (this: void) => void, catalog?: readonly string[]): Result<NameplateTakeover> {
    const read = protect(() => {
        if (!sameOwner(host)) return fail("Nameplate owner changed before replacement");
        const saved = {
            host, catalog, rootEvents: {}, castEvents: {}, parked: {}, auras: {}, control: {}, cast: {}, auraWork: {}, castWork: {},
        } as NameplateTakeoverState;
        if (attachment === "carrier" && scope !== undefined) {
            const layers = rootLayers(host.stock);
            if (layers.ok) {
                const held = holdNameplateRoot(host.stock, layers.value, scope, () => nameplateOwnership(host) !== false, lost);
                if (held.ok) saved.root = held.value;
            }
        }
        return ok(saved);
    });
    return read.ok ? read.value : read;
}

function suspendEvents(saved: NameplateTakeoverState): Result<void> {
    if (saved.catalog !== undefined && saved.root !== undefined) {
        const parked = parkPlateChildren(saved.host.stock, saved.parked);
        if (!parked.ok) return parked;
        const nativeAuras = saved.auras.muted !== true || saved.control.muted !== true;
        const stopped = holdPlateEvents(saved.rootEvents, saved.host.stock, saved.catalog, true, nativeAuras);
        if (!stopped.ok) return stopped;
        if (saved.rootEvents.snapshot !== undefined) {
            saved.eventsPending = undefined;
            return ok(undefined);
        }
    }
    const result = protect(() => {
        const captured = captureReadableFrameEvents(saved.host.stock, events ??= supportedFrameEvents(replacedEvents));
        if (!captured.ok) return captured;
        const current = captured.value.events;
        const previous = saved.events;
        if (previous !== undefined && current.length > 0) {
            const snapshot = ownedArray<FrameEventSnapshot[number]>();
            for (const entry of previous) {
                if (!current.some(next => next.event === entry.event)) snapshot.push(entry);
            }
            for (const entry of current) snapshot.push(entry);
            saved.events = snapshot;
        } else saved.events ??= current;
        const removed = removeCapturedFrameEvents(saved.host.stock, current);
        return removed.ok ? ok(captured.value.complete) : removed;
    });
    saved.eventsPending = result.ok && result.value.ok && result.value.value ? undefined : true;
    return ok(undefined);
}

/** Hide the replaced stock visuals after the addon surface becomes visible. */
export function suspendNameplate(this: void, takeover: NameplateTakeover): Result<void> {
    const saved = takeover as NameplateTakeoverState;
    const applied = protect(() => {
        if (!sameOwner(saved.host)) return fail("Nameplate owner changed before replacement");
        if (saved.root !== undefined) {
            const hidden = saved.root.mute();
            if (hidden.ok) {
                return suspendEvents(saved);
            }
            const reverted = saved.root.restore();
            if (!reverted.ok) return reverted;
            saved.root = undefined;
        }
        const paint = readPaint(saved.host);
        if (!paint.ok) return paint;
        const animations = readAnimations(saved.host.stock);
        if (!animations.ok) return animations;
        saved.paint = paint.value;
        saved.animations = animations.value;
        for (const { animation, playing } of animations.value) {
            if (playing) animation.Stop();
            if (reveal(animation.IsPlaying()) !== false) return fail("Cannot stop Blizzard nameplate animation");
        }
        const painted = mutePaint(paint.value);
        return painted.ok ? suspendEvents(saved) : painted;
    });
    return applied.ok ? applied.value : applied;
}

/** Reapply an active stock takeover after Blizzard updates its presentation. */
export function refreshNameplatePaint(this: void, takeover: NameplateTakeover, exposed?: true): Result<void> {
    const saved = takeover as NameplateTakeoverState;
    const result = protect(() => {
        if (!sameOwner(saved.host)) return fail("Nameplate owner changed before refreshing paint");
        const paint = saved.root?.mute(exposed) ?? (saved.paint === undefined ? fail("Stock paint is unavailable") : mutePaint(saved.paint));
        if (!paint.ok) return paint;
        return suspendEvents(saved);
    });
    return result.ok ? result.value : result;
}
