import type { RuntimeScope } from "../src/runtime";
import { createFramePool } from "../src/frame-pool";
import { ownedArray, ownedMap, ownedSet, type OwnedReadonlyArray } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import { fail, ok, type Failure, type Result } from "../src/result";
import { batch, readonly, ref, type SignalRef } from "../state";
import { canWriteRegion } from "./frame-access";
import type { Frame } from "./frames";
import { useEvent } from "./hooks";
import { observeNameplateDriver } from "./nameplate-driver";
import { applyStackBounds, releaseStackBounds, type NameplateStackBounds } from "./nameplate-stacking";
import { attachNameplate, hasNativeNameplate, isNameplateSurfaceHidden, isNameplateSurfaceVisible, nameplateEventUnit, nameplateHost, nameplateMatches, nameplateOwnership,
    nameplateTokens, readNameplateVisibility, sameNameplateHost, type NativeNameplate } from "./nameplate-host";
import { muteNameplateLayer, nameplateEventCapturePending, nameplateLayerRestorePending, nameplateTakeoverMatches, refreshNameplatePaint,
    restoreNameplate, snapshotNameplate, suspendNameplate, type NameplatePaintLayer, type NameplateTakeover } from "./nameplate-takeover";
import { api, reveal } from "./native";
import { protect } from "./protect";
import { parkNameplateVisual } from "./reparent-frame";
import { normalizeDriverInteger, resolveNameplatesDriverConfig, type NameplatesDriverConfig } from "./nameplates-driver-config";
import { createNameplateRecovery } from "./nameplates-driver-recovery";

export interface NameplatesDriverSlot<Identity> {
    readonly index: number;
    readonly unit: SignalRef<string | undefined>;
    readonly identity: SignalRef<Identity | undefined>;
    readonly shown: SignalRef<boolean>;
    readonly paintRevision: SignalRef<number>;
    /** Clear this slot's presentation before the driver returns its visual to the pool. */
    release(this: void): void;
}

export interface NameplatesDriverAdapter<Identity, Slot extends NameplatesDriverSlot<Identity>, Data> {
    /** Complete client event catalog for an exclusive stock takeover when replacement layers are ready. */
    readonly stockEventCatalog?: readonly string[];
    /** Dispose per-slot listeners and timers with the visual pool, even when the module stays loaded. */
    createSlot(this: void, index: number, lifetime: RuntimeScope | undefined): Slot;
    readIdentity(this: void, unit: string): Result<Identity>;
    readVisualData(this: void, unit: string): Result<Data>;
    bindVisual(this: void, slot: Slot, unit: string, identity: Identity, data: Data): void;
    /** Finish configuring an attached slot before the driver shows it. */
    onBound?(this: void, slot: Slot, host: NativeNameplate): void;
    refreshVisual?(this: void, slot: Slot, unit: string, identity: Identity, host: NativeNameplate, added: boolean): void;
    exclusion?(this: void, identity: Identity): string | undefined;
    readVisibleLimit?(this: void): number;
    hideStockControl?(this: void): boolean;
    /** Optional stable stacking geometry. Does not change the click target or enable stacking. */
    stackingBounds?(this: void, slot: Slot): NameplateStackBounds | undefined;
    onTargetChanged?(this: void, slot: Slot, targeted: boolean): void;
    onCombatEnded?(this: void): void;
    onRestrictionsChanged?(this: void): void;
}

interface ActivePlate<Slot> { readonly stock: NameplateTakeover; readonly slot: Slot; painted?: true; paintChecks: number; hiddenSince?: number; stacking?: boolean }
interface Candidate<Identity> {
    readonly host: NativeNameplate;
    readonly identity: Identity;
}
type RefreshReason = "update" | "added";

let nextDriverId = 0;

function describeVisibility(host: NativeNameplate, visual?: Frame): string {
    const read = readNameplateVisibility(host, visual);
    if (!read.ok) return read.reason;
    const { visualShown, visualVisible, rootAlpha, healthAlpha, nameAlpha } = read.value;
    return `Kumi surface shown ${String(visualShown)}, visible ${String(visualVisible)}, Blizzard root alpha ${String(rootAlpha)}, Blizzard HP alpha ${String(healthAlpha)}, Blizzard name alpha ${String(nameAlpha)}`;
}

/** Manage a pool of addon visuals and Blizzard nameplate lifecycles from a component or store setup. */
export function createNameplatesDriver<Identity, Slot extends NameplatesDriverSlot<Identity>, Data>(this: void,
    adapter: NameplatesDriverAdapter<Identity, Slot, Data>, config: NameplatesDriverConfig = {}) {
    const scope = currentScope();
    const options = resolveNameplatesDriverConfig(config);
    const { poolSize, visibleLimit, attachesPerFrame, discoveryAttempts } = options;
    const discoveriesPerFrame = Math.max(8, attachesPerFrame);
    nextDriverId += 1;
    const prefix = "kumi.nameplates." + String(nextDriverId) + ".";
    const reconcileKey = prefix + "reconcile";
    const attachKey = prefix + "attach";
    const attachBudgetKey = prefix + "attach-budget";
    const earlyAddsKey = prefix + "clear-early-adds";
    const warmKey = prefix + "warm";
    const warmHost = scope?.frameJobs.batchHost ?? scope?.frameJobs;
    const restoreKey = prefix + "restore";
    const firstPaintKey = prefix + "first-paint";
    // How long a bound slot waits for the view to show its surface before the driver retries it.
    const viewWaitMs = 5000;
    const pool = createFramePool<Slot>(undefined, "recent");
    let lifetime: RuntimeScope | undefined;
    const slots = ref<OwnedReadonlyArray<Slot>>(ownedArray<Slot>());
    const frames = ownedMap<number, Frame>();
    const surfaces = ownedMap<number, Frame>();
    const blockedSlots = ownedMap<number, Frame>();
    const active = ownedMap<string, ActivePlate<Slot>>();
    const baseOwners = ownedMap<Frame, string>();
    const stockOwners = ownedMap<Frame, string>();
    const pendingRemovals = ownedMap<string, number>();
    const pendingRestore = ownedMap<Frame, NameplateTakeover>();
    const refreshUnits = ownedMap<string, RefreshReason>();
    const earlyAdds = ownedSet<string>();
    const waitingForPaint = ownedSet<string>();
    const repaintUnits = ownedSet<string>();
    let dirtyUnits = ownedSet<string>();
    let discoveryBacklog = ownedSet<string>();
    const waiting = ownedMap<string, Candidate<Identity>>();
    let applied = false;
    let observingDriver = false;
    let scanHosts = false;
    let target: string | undefined;
    let focus: string | undefined;
    let attachBudget = attachesPerFrame;
    let removalSequence = 0;
    let lastFallback: { unit: string; reason: string } | undefined;
    const recovery = createNameplateRecovery(scope, options, () => applied, queueRecovery, retryPending);
    const { present, rejected, discovering, deferredDiscovery, readyRejected, resumeDiscovery,
        scheduleSlowRecovery, deferRejectedRead, retryDiscovery, cancelRetries } = recovery;

    function readVisibleLimit(): number {
        return Math.min(visibleLimit, normalizeDriverInteger(adapter.readVisibleLimit?.(), 0, visibleLimit));
    }

    function retryPending(this: void, rejectedReady: boolean, discoveryReady: boolean) {
        const blocked = blockedSlots.size;
        const restoring = pendingRestore.size;
        if (blockedSlots.size > 0) retryBlockedSlots();
        for (const [unit, removal] of pendingRemovals) confirmRemoval(unit, removal);
        const restored = retryRestores();
        if (rejectedReady || discoveryReady || blockedSlots.size < blocked || pendingRestore.size < restoring) queueRecovery();
        if (!restored.ok || blockedSlots.size > 0 || pendingRemovals.size > 0) scope?.nextTick(scheduleSlowRecovery, "Next tick / plate recovery");
    }

    function requestRefresh(unit: string, reason: RefreshReason): void {
        if (refreshUnits.get(unit) !== "added") refreshUnits.set(unit, reason);
        queueUnit(unit);
    }

    function restore(saved: NameplateTakeover): Result<void> {
        const result = restoreNameplate(saved);
        if (!result.ok) {
            pendingRestore.set(saved.host.stock, saved);
            scope?.frameJobs.queue(restoreKey, () => {
                const restored = retryRestores();
                queueRecovery();
                if (!restored.ok) scheduleSlowRecovery();
            }, { lane: "normal", label: "Restore Blizzard nameplates" });
        }
        return result;
    }

    function parkSlot(index: number, frame: Frame, host: NativeNameplate): boolean {
        const parked = parkNameplateVisual(frame);
        pool.setReady(index, parked.ok);
        pool.release(index);
        if (parked.ok) return true;
        blockedSlots.set(index, host.base);
        lastFallback = { unit: host.unit, reason: "Return visual to pool: " + parked.reason };
        scheduleSlowRecovery();
        return false;
    }

    function carrierBlocked(base: Frame): boolean {
        for (const [, blocked] of blockedSlots) if (blocked === base) return true;
        return false;
    }

    function release(unit: string): Result<void> {
        const plate = active.get(unit);
        if (plate === undefined) return ok(undefined);
        active.delete(unit);
        if (plate.stacking) releaseStackBounds(plate.stock.host);
        waitingForPaint.delete(unit);
        repaintUnits.delete(unit);
        baseOwners.delete(plate.stock.host.base);
        stockOwners.delete(plate.stock.host.stock);
        let cleanupFailure: Failure | undefined;
        const cleared = batch(() => {
            const released = protect(plate.slot.release);
            if (!released.ok) cleanupFailure = released;
            plate.slot.shown.value = false;
            plate.slot.unit.value = undefined;
            plate.slot.identity.value = undefined;
        });
        const frame = frames.get(plate.slot.index);
        if (frame !== undefined) parkSlot(plate.slot.index, frame, plate.stock.host);
        else pool.release(plate.slot.index);
        const restored = restore(plate.stock);
        queueAttachments();
        return cleanupFailure ?? (cleared.ok ? restored : cleared);
    }

    function releaseOtherOwner(owner: string | undefined, unit: string): void {
        if (owner === undefined || owner === unit) return;
        refreshUnits.delete(owner);
        const released = release(owner);
        if (!released.ok) scope?.nextTick(() => released);
        // A reused carrier does not imply the old token left the screen.
        armDiscovery(owner);
        deferRemovalCheck(owner);
    }

    function releaseConflictingOwners(host: NativeNameplate): void {
        releaseOtherOwner(baseOwners.get(host.base), host.unit);
        releaseOtherOwner(stockOwners.get(host.stock), host.unit);
    }

    function muteLayer(this: void, index: number, unit: string, kind: NameplatePaintLayer, custom: boolean): Result<void> {
        const plate = active.get(unit);
        if (plate?.slot.index !== index) return fail("Nameplate layer owner changed");
        if (plate.painted !== true && kind !== "auras") return fail("Nameplate surface is not visible yet");
        return muteNameplateLayer(plate.stock, kind, custom || (kind === "control" && adapter.hideStockControl?.() === true));
    }

    function bindSurface(this: void, index: number, frame?: Frame, owner?: Slot): void {
        if (owner !== undefined && pool.get(index) !== owner) return;
        if (frame === undefined) surfaces.delete(index);
        else surfaces.set(index, frame);
    }

    function setupStacking(plate: ActivePlate<Slot>) {
        if (!plate.painted) return;
        const bounds = adapter.stackingBounds?.(plate.slot);
        if (bounds === undefined) {
            if (plate.stacking) releaseStackBounds(plate.stock.host);
            plate.stacking = undefined;
        } else if (plate.stacking !== true) plate.stacking = applyStackBounds(plate.stock.host, bounds);
    }

    function presentSurface(this: void, slot: Slot): boolean {
        const unit = slot.unit.value;
        const plate = unit === undefined ? undefined : active.get(unit);
        if (unit === undefined || plate === undefined || plate.slot !== slot || !slot.shown.value) return false;
        if (plate.painted === true) return true;
        const surface = surfaces.get(slot.index);
        if (surface === undefined || !isNameplateSurfaceVisible(surface)) return false;
        const paint = suspendNameplate(plate.stock);
        if (!paint.ok) {
            reject(plate.stock.host, "Present paint: " + paint.reason);
            const restored = release(unit);
            if (!restored.ok) scope?.nextTick(() => restored);
            return true;
        }
        plate.painted = true;
        setupStacking(plate);
        waitingForPaint.delete(unit);
        rejected.delete(unit);
        if (adapter.hideStockControl?.() === true) muteLayer(slot.index, unit, "control", true);
        slot.paintRevision.value += 1;
        return true;
    }

    function surfaceWaiting(slot: Slot): boolean {
        const surface = surfaces.get(slot.index);
        return surface !== undefined && isNameplateSurfaceHidden(surface);
    }

    /** The reason to give up on a plate's first paint, or undefined to check again next frame. */
    function paintFailure(plate: ActivePlate<Slot>, now: number | undefined): string | undefined {
        // The view shows the surface from its own budgeted flush, which can trail a burst of attachments in
        // combat by several frames. Count paint checks only after the surface is shown, so the lag cannot
        // release a healthy slot and leave the stock plate in place. A view that never shows it still times out.
        if (surfaceWaiting(plate.slot)) {
            plate.hiddenSince ??= now;
            const since = plate.hiddenSince;
            return now === undefined || since === undefined || now - since < viewWaitMs ? undefined : "Kumi view did not show the surface";
        }
        if (plate.paintChecks === 0) return "Kumi nameplate surface did not show";
        plate.paintChecks -= 1;
    }

    function checkFirstPaint(this: void): boolean {
        const now = scope?.frameJobs.nowMs?.();
        for (const unit of waitingForPaint) {
            const plate = active.get(unit);
            if (plate === undefined || presentSurface(plate.slot)) continue;
            const failure = paintFailure(plate, now);
            if (failure === undefined) continue;
            reject(plate.stock.host, failure);
            const restored = release(unit);
            if (!restored.ok) scope?.nextTick(() => restored);
        }
        return waitingForPaint.size > 0;
    }

    function bind(this: void, index: number, frame?: Frame, owner?: Slot) {
        if (owner !== undefined && pool.get(index) !== owner) return;
        blockedSlots.delete(index);
        pool.setReady(index, frame !== undefined);
        if (frame === undefined) frames.delete(index);
        else {
            if (adapter.stockEventCatalog !== undefined) protect(() => {
                if (canWriteRegion(frame)) frame.SetFlattensRenderLayers?.(true);
            });
            frames.set(index, frame);
            queueAttachments();
        }
    }

    function reject(host: NativeNameplate, reason: string): void {
        lastFallback = { unit: host.unit, reason };
        recovery.reject(host, reason);
    }

    function bindUnit(host: NativeNameplate, identity: Identity, slot: Slot) {
        const unit = host.unit;
        if (pendingRestore.has(host.stock)) return;
        const frame = frames.get(slot.index);
        const data = adapter.readVisualData(unit);
        if (frame === undefined) return reject(host, "Kumi slot has no native frame");
        if (!data.ok) return reject(host, "Visual data: " + data.reason);
        if (pool.acquire(slot.index) === undefined) return;
        const attached = attachNameplate(frame, host);
        if (!attached.ok) {
            reject(host, "Attach: " + attached.reason);
            if (!parkSlot(slot.index, frame, host)) return "blockedSlot" as const;
            return;
        }
        const snapshot = snapshotNameplate(host, attached.value, scope, () => {
            const plate = active.get(unit);
            if (plate === undefined || plate.stock.host !== host || plate.painted !== true) return;
            const repaired = refreshNameplatePaint(plate.stock, true);
            if (repaired.ok) return;
            reject(host, "Restore opacity hold: " + repaired.reason);
            const restored = release(unit);
            if (!restored.ok) scope?.nextTick(() => restored);
        }, adapter.stockEventCatalog);
        if (!snapshot.ok) {
            reject(host, "Snapshot: " + snapshot.reason);
            if (!parkSlot(slot.index, frame, host)) return "blockedSlot" as const;
            return;
        }
        active.set(unit, { stock: snapshot.value, slot, paintChecks: 1 });
        waiting.delete(unit);
        if (target === undefined && nameplateMatches(unit, "target")) target = unit;
        if (focus === undefined && nameplateMatches(unit, "focus")) focus = unit;
        baseOwners.set(host.base, unit);
        stockOwners.set(host.stock, unit);
        discovering.delete(unit);
        deferredDiscovery.delete(unit);
        const bound = batch(() => {
            slot.identity.value = identity;
            slot.unit.value = unit;
            adapter.bindVisual(slot, unit, identity, data.value);
            adapter.onBound?.(slot, host);
        });
        if (!bound.ok) {
            reject(host, "Bind visual: " + bound.reason);
            const released = release(unit);
            if (!released.ok) scope?.nextTick(() => released);
            return blockedSlots.has(slot.index) ? "blockedSlot" as const : undefined;
        }
        slot.shown.value = true;
        // A slot recycled in the same frame can already be visible without a new OnShow.
        if (!presentSurface(slot)) {
            waitingForPaint.add(unit);
            scope?.frameJobs.queue(firstPaintKey, checkFirstPaint, { lane: "normal", label: "Verify nameplate first paint" });
        }
    }

    function spendAttachBudget(): boolean {
        if (scope === undefined || attachBudget === 0) return false;
        if (attachBudget === attachesPerFrame) {
            scope.frameJobs.queue(attachBudgetKey, () => {
                attachBudget = attachesPerFrame;
            },
            { lane: "user", label: "Reset nameplate attach budget" });
        }
        attachBudget -= 1;
        return true;
    }

    function immediateSlot(): Slot | undefined {
        if (attachBudget === 0 || waiting.size > 0 || active.size >= readVisibleLimit()) return;
        return freeSlot();
    }

    function possibleReusedHost(unit: string) {
        if (active.size === 0) return;
        const conflict = protect(() => {
            const base = reveal(api.C_NamePlate.GetNamePlateForUnit(unit, false)) as NativeNameplate["base"] | undefined;
            if (base === undefined) return;
            if (baseOwners.has(base)) return true;
            const stock = reveal(base.UnitFrame);
            return stock === undefined ? undefined : stockOwners.has(stock);
        });
        if (!conflict.ok || conflict.value !== false) return nameplateHost(unit);
    }

    function claimOnDriverAdd(this: void, token: string): void {
        if (!applied) return;
        const unit = nameplateEventUnit(token);
        if (unit === undefined) return;
        pendingRemovals.delete(unit);
        present.add(unit);
        deferredDiscovery.delete(unit);
        discovering.set(unit, discoveryAttempts);
        if (active.has(unit)) requestRefresh(unit, "added");
        queueUnit(unit);
        if (active.has(unit)) return;
        let slot = immediateSlot();
        const host = slot === undefined ? possibleReusedHost(unit) : nameplateHost(unit);
        if (host?.ok !== true) return;
        releaseConflictingOwners(host.value);
        slot ??= immediateSlot();
        if (slot === undefined || pendingRestore.has(host.value.stock) || carrierBlocked(host.value.base)) return;
        const identity = adapter.readIdentity(unit);
        if (!identity.ok || adapter.exclusion?.(identity.value) !== undefined) return;
        if (!spendAttachBudget()) return;
        bindUnit(host.value, identity.value, slot);
        if (active.has(unit)) {
            dirtyUnits.delete(unit);
            discoveryBacklog.delete(unit);
            refreshUnits.delete(unit);
            earlyAdds.add(unit);
            scope?.frameJobs.queue(earlyAddsKey, () => earlyAdds.clear(),
                { lane: "user", label: "Clear early nameplate adds" });
        }
    }

    function inspectCurrentTarget(listed: OwnedReadonlyArray<string>): string {
        const target = nameplateHost("target");
        if (!target.ok) return "Host: " + target.reason;
        const { unit, stock } = target.value;
        const current = active.get(unit);
        if (current !== undefined && sameNameplateHost(current.stock.host, target.value)) {
            const stacking = current.stacking === undefined ? "stock" : current.stacking ? "fixed" : "unavailable";
            return `${describeVisibility(target.value, surfaces.get(current.slot.index))}, first paint ${String(current.painted === true)}, stacking bounds ${stacking}`;
        }
        if (pendingRestore.has(stock)) return "Waiting to restore Blizzard UnitFrame";
        if (carrierBlocked(target.value.base)) return "Waiting to return the carrier's previous Kumi slot to the pool";
        const declined = rejected.get(unit);
        if (declined?.stock === stock) {
            const retry = declined.readyToRetry === true ? "ready" : declined.backoff ?? "next frame";
            return declined.reason + ". Retry " + retry;
        }
        const identity = adapter.readIdentity(unit);
        if (!identity.ok) return "Identity: " + identity.reason;
        const skipped = adapter.exclusion?.(identity.value);
        if (skipped !== undefined) return skipped;
        const discovered = nameplateHost(unit);
        if (!discovered.ok) return "Token host: " + discovered.reason;
        if (!sameNameplateHost(discovered.value, target.value)) return "Target and token point to different native hosts";
        const enumeration = listed.includes(unit);
        const discovery = deferredDiscovery.has(unit) ? "deferred" : String(discovering.get(unit) ?? 0);
        return `${unit}: known ${String(present.has(unit))}, listed ${String(enumeration)}, discovery ${discovery}, pending removal ${String(pendingRemovals.has(unit))}, ready slots ${String(frames.size)}, active slots ${String(active.size)}`;
    }

    function inspectTarget(this: void): string {
        const listed = nameplateTokens();
        const current = inspectCurrentTarget(listed);
        const fallback = lastFallback === undefined ? "" : `. Last fallback ${lastFallback.unit}: ${lastFallback.reason}`;
        const missing = ownedArray<string>();
        let painted = 0;
        let fixed = 0;
        let unavailable = 0;
        let awaitingPaint = 0;
        let awaitingView = 0;
        for (const unit of listed) {
            const plate = active.get(unit);
            let issue: string | undefined;
            if (plate !== undefined) {
                const host = nameplateHost(unit);
                if (!host.ok) issue = "host: " + host.reason;
                else if (!sameNameplateHost(plate.stock.host, host.value)) issue = "slot still points to a different carrier";
                else if (plate.painted !== true) {
                    if (surfaceWaiting(plate.slot)) awaitingView += 1;
                    else awaitingPaint += 1;
                    continue;
                } else {
                    const surface = surfaces.get(plate.slot.index);
                    if (surface !== undefined && isNameplateSurfaceVisible(surface)) {
                        painted += 1;
                        if (plate.stacking === true) fixed += 1;
                        if (plate.stacking === false) unavailable += 1;
                        continue;
                    }
                    issue = "painted surface hidden or unavailable";
                }
            }
            if (missing.length < 12) {
                const attempts = discovering.get(unit);
                const reason = issue ?? rejected.get(unit)?.reason ?? (deferredDiscovery.has(unit) ? "deferred discovery"
                    : attempts !== undefined ? "discovery " + String(attempts) : present.has(unit) ? "tracked without a slot" : "not tracked");
                missing.push(unit + " " + reason);
            }
        }
        const counts = `Enumerated ${listed.length}, painted ${painted}, fixed bounds ${fixed}, unavailable ${unavailable}, awaiting paint ${awaitingPaint}, awaiting view ${awaitingView}, slots ${frames.size}, blocked ${blockedSlots.size}, pending restore ${pendingRestore.size}`;
        return `${current}${fallback}. ${counts}${missing.length > 0 ? ". Without visible Kumi surfaces: " + missing.join(", ") : ""}`;
    }

    function armDiscovery(unit: string): void {
        if (present.has(unit) && !pendingRemovals.has(unit) && !discovering.has(unit) && !deferredDiscovery.has(unit)) {
            discovering.set(unit, discoveryAttempts);
        }
    }

    function inspectUnit(unit: string, repaint: boolean): Result<void> {
        const old = active.get(unit);
        waiting.delete(unit);
        const discovered = nameplateHost(unit);
        if (!discovered.ok) {
            if (discovered.excluded === true) {
                discovering.delete(unit);
                deferredDiscovery.delete(unit);
                rejected.delete(unit);
            } else {
                if (old !== undefined) {
                    lastFallback = { unit, reason: discovered.reason };
                    if (repaint && !refreshUnits.has(unit)) refreshUnits.set(unit, "update");
                    armDiscovery(unit);
                }
                if (retryDiscovery(unit)) dirtyUnits.add(unit);
                if (old === undefined) deferRejectedRead(unit);
                if (old !== undefined && nameplateOwnership(old.stock.host) !== false) return ok(undefined);
            }
            refreshUnits.delete(unit);
            return release(unit);
        }
        const host = discovered.value;
        releaseConflictingOwners(host);
        const current = old !== undefined && nameplateTakeoverMatches(old.stock, host) ? old : undefined;
        if (old !== undefined && current === undefined) {
            lastFallback = { unit, reason: "Native host or stock frame changed" };
            const released = release(unit);
            if (!released.ok) scope?.nextTick(() => released);
        }
        const declined = rejected.get(unit);
        if (declined?.stock === host.stock && declined.readyToRetry !== true) return ok(undefined);
        if (pendingRestore.has(host.stock) || carrierBlocked(host.base)) {
            armDiscovery(unit);
            return ok(undefined);
        }
        const reason = refreshUnits.get(unit);
        const prior = current?.slot.identity.value;
        const latest = prior === undefined || reason !== undefined ? adapter.readIdentity(unit) : ok(prior);
        if (!latest.ok) {
            armDiscovery(unit);
            if (retryDiscovery(unit)) dirtyUnits.add(unit);
            deferRejectedRead(unit);
            if (prior === undefined) return ok(undefined);
        }
        const identity = latest.ok ? latest.value : prior!;
        const excluded = adapter.exclusion?.(identity);
        if (excluded !== undefined) {
            if (current !== undefined) lastFallback = { unit, reason: excluded };
            discovering.delete(unit);
            deferredDiscovery.delete(unit);
            rejected.delete(unit);
            refreshUnits.delete(unit);
            return release(unit);
        }
        if (latest.ok) {
            discovering.delete(unit);
            deferredDiscovery.delete(unit);
        }
        if (current === undefined) {
            if (latest.ok) waiting.set(unit, { host, identity });
            return ok(undefined);
        }
        if (!repaint && reason === undefined) return ok(undefined);
        if (current.painted === true) {
            const refreshed = refreshNameplatePaint(current.stock);
            if (!refreshed.ok) {
                reject(host, "Refresh paint: " + refreshed.reason);
                return release(unit);
            }
            current.slot.paintRevision.value += 1;
            if (adapter.hideStockControl?.() === true) muteLayer(current.slot.index, unit, "control", true);
        }
        if (reason === undefined || !latest.ok) return ok(undefined);
        refreshUnits.delete(unit);
        return batch(() => {
            current.slot.identity.value = identity;
            setupStacking(current);
            adapter.refreshVisual?.(current.slot, unit, identity, host, reason === "added");
        });
    }

    function nextWaiting(): Candidate<Identity> | undefined {
        const priority = (target === undefined ? undefined : waiting.get(target)) ?? (focus === undefined ? undefined : waiting.get(focus));
        if (priority !== undefined) return priority;
        for (const [, candidate] of waiting) return candidate;
    }

    function freeSlot(): Slot | undefined {
        return pool.peek();
    }

    function attachWaiting(this: void): boolean {
        const limit = readVisibleLimit();
        let probes = attachesPerFrame;
        while (probes > 0 && attachBudget > 0 && active.size < limit) {
            const candidate = nextWaiting();
            const slot = freeSlot();
            if (candidate === undefined || slot === undefined) return false;
            const unit = candidate.host.unit;
            waiting.delete(unit);
            probes -= 1;
            if (dirtyUnits.has(unit) || discoveryBacklog.has(unit) || pendingRemovals.has(unit)) continue;
            const latest = nameplateHost(unit);
            if (!latest.ok || !sameNameplateHost(latest.value, candidate.host)) {
                armDiscovery(unit);
                if (retryDiscovery(unit)) queueUnit(unit);
                continue;
            }
            releaseConflictingOwners(latest.value);
            if (pendingRestore.has(latest.value.stock) || carrierBlocked(latest.value.base)) {
                armDiscovery(unit);
                continue;
            }
            if (!spendAttachBudget()) break;
            bindUnit(latest.value, candidate.identity, slot);
            if (active.has(unit)) refreshUnits.delete(unit);
        }
        return waiting.size > 0 && active.size < limit;
    }

    function queueAttachments() {
        if (applied && waiting.size > 0 && active.size < readVisibleLimit()) {
            scope?.frameJobs.queue(attachKey, attachWaiting, { lane: "user", label: "Attach Kumi nameplates" });
        }
    }

    function enforceVisibleLimit(): void {
        const limit = readVisibleLimit();
        if (active.size <= limit) return;
        const units = ownedArray<string>();
        for (const [unit] of active) if (unit !== target && unit !== focus) units.push(unit);
        units.sort((left, right) => left === right ? 0 : left < right ? 1 : -1);
        if (focus !== undefined && focus !== target && active.has(focus)) units.push(focus);
        if (target !== undefined && active.has(target)) units.push(target);
        for (const unit of units) {
            if (active.size <= limit) break;
            const plate = active.get(unit);
            const identity = plate?.slot.identity.value;
            if (plate === undefined || identity === undefined) continue;
            const released = release(unit);
            if (!released.ok) scope?.nextTick(() => released);
            waiting.set(unit, { host: plate.stock.host, identity });
        }
    }

    function inspectQueuedUnit(unit: string): Result<void> {
        discoveryBacklog.delete(unit);
        dirtyUnits.delete(unit);
        if (!present.has(unit) && !active.has(unit) || pendingRemovals.has(unit) || (!active.has(unit) && deferredDiscovery.has(unit))) {
            return ok(undefined);
        }
        return inspectUnit(unit, repaintUnits.delete(unit));
    }

    function reconcile(this: void) {
        if (!applied) return;
        if (scanHosts) {
            scanHosts = false;
            for (const unit of nameplateTokens()) {
                if (!present.has(unit)) discovering.set(unit, discoveryAttempts);
                present.add(unit);
                dirtyUnits.add(unit);
            }
            for (const [unit] of active) dirtyUnits.add(unit);
            updateTarget();
            updateFocus();
        }
        if (discoveryBacklog.size === 0) {
            const empty = discoveryBacklog;
            discoveryBacklog = dirtyUnits;
            dirtyUnits = empty;
        }
        let remaining = discoveriesPerFrame;
        let failure: Failure | undefined;
        if (target !== undefined && (discoveryBacklog.has(target) || dirtyUnits.has(target))) {
            const result = inspectQueuedUnit(target);
            if (!result.ok) failure = result;
            remaining -= 1;
        }
        if (focus !== undefined && focus !== target && (discoveryBacklog.has(focus) || dirtyUnits.has(focus))) {
            const result = inspectQueuedUnit(focus);
            if (!result.ok) failure ??= result;
            remaining -= 1;
        }
        for (const unit of discoveryBacklog) {
            if (remaining === 0) break;
            const result = inspectQueuedUnit(unit);
            if (!result.ok) failure ??= result;
            remaining -= 1;
        }
        enforceVisibleLimit();
        queueAttachments();
        const more = discoveryBacklog.size > 0 || dirtyUnits.size > 0;
        if (failure !== undefined) {
            if (more) scope?.nextTick(queue, "Next tick / plate hosts");
            return failure;
        }
        return more;
    }

    function queue() {
        if (!applied || scope === undefined) return;
        scope.frameJobs.queue(reconcileKey, reconcile, { lane: "user", label: "Nameplates host changes" });
    }

    function queueUnit(unit: string): void {
        dirtyUnits.add(unit);
        queue();
    }

    function queueRecovery(this: void): void {
        for (const [unit] of discovering) dirtyUnits.add(unit);
        for (const [unit, record] of rejected) if (record.readyToRetry === true) dirtyUnits.add(unit);
        if (dirtyUnits.size > 0 || discoveryBacklog.size > 0) queue();
        queueAttachments();
    }

    function queueScan() {
        if (!applied) return;
        scanHosts = true;
        queue();
    }

    function warm(this: void): boolean {
        if (!applied || slots.value.length >= poolSize) return false;
        const next = ownedArray<Slot>();
        for (const slot of slots.value) next.push(slot);
        const created = adapter.createSlot(next.length + 1, lifetime);
        if (!pool.register(created.index, created, frames.has(created.index) && !blockedSlots.has(created.index))) {
            throw new Error("Duplicate nameplate slot index");
        }
        next.push(created);
        slots.value = next;
        return slots.value.length < poolSize;
    }

    function observeDriver(this: void) {
        if (!observingDriver && scope !== undefined) {
            observingDriver = observeNameplateDriver(scope, claimOnDriverAdd, releaseOnDriverRemove, refreshStockLayout);
        }
    }

    function activate(this: void) {
        lifetime ??= scope?.fork();
        applied = true;
        if (blockedSlots.size > 0 || pendingRestore.size > 0) scheduleSlowRecovery();
        observeDriver();
        warmHost?.queue(warmKey, warm, { lane: "idle", label: "Nameplates visual pool", retain: true, warmup: true });
        queueScan();
        return ok(undefined);
    }

    function deactivate(this: void): Result<void> {
        applied = false;
        warmHost?.cancel(warmKey);
        scope?.frameJobs.cancel(reconcileKey);
        scope?.frameJobs.cancel(attachKey);
        scope?.frameJobs.cancel(attachBudgetKey);
        scope?.frameJobs.cancel(earlyAddsKey);
        scope?.frameJobs.cancel(firstPaintKey);
        cancelRetries();
        scanHosts = false;
        target = undefined;
        focus = undefined;
        dirtyUnits.clear();
        discoveryBacklog.clear();
        waiting.clear();
        attachBudget = attachesPerFrame;
        discovering.clear();
        deferredDiscovery.clear();
        pendingRemovals.clear();
        present.clear();
        earlyAdds.clear();
        waitingForPaint.clear();
        repaintUnits.clear();
        let failure: Failure | undefined;
        for (const [unit] of active) {
            const result = release(unit);
            if (!result.ok) failure ??= result;
        }
        const restored = retryRestores();
        scope?.frameJobs.cancel(restoreKey);
        if (!restored.ok) return failure ?? restored;
        rejected.clear();
        refreshUnits.clear();
        lastFallback = undefined;
        surfaces.clear();
        // Keep only parked-frame retries alive until the native carrier is writable.
        for (const [index] of frames) if (!blockedSlots.has(index)) frames.delete(index);
        pool.clear();
        const closed = lifetime?.dispose();
        lifetime = undefined;
        if (closed !== undefined && !closed.ok) failure ??= closed;
        slots.value = ownedArray<Slot>();
        return failure ?? ok(undefined);
    }

    function retryRestores(): Result<void> {
        let failure: Failure | undefined;
        for (const [frame, saved] of pendingRestore) {
            const restored = restoreNameplate(saved);
            if (!restored.ok) failure ??= restored;
            else pendingRestore.delete(frame);
        }
        return failure ?? ok(undefined);
    }

    function updateIdentity(unit: string, plate: ActivePlate<Slot>): void {
        const identity = adapter.readIdentity(unit);
        if (!identity.ok) return;
        const excluded = adapter.exclusion?.(identity.value);
        if (excluded === undefined) {
            plate.slot.identity.value = identity.value;
            setupStacking(plate);
            return;
        }
        lastFallback = { unit, reason: excluded };
        const released = release(unit);
        if (!released.ok) scope?.nextTick(() => released);
    }

    function refreshIdentity(this: void, token: string) {
        if (!applied) return;
        const readable = nameplateEventUnit(token);
        const unit = readable === "target" ? target : readable;
        if (unit === undefined || !present.has(unit) || pendingRemovals.has(unit)) return;
        const plate = active.get(unit);
        if (plate !== undefined) updateIdentity(unit, plate);
        else if (!deferredDiscovery.has(unit)) {
            armDiscovery(unit);
            queueUnit(unit);
        }
    }

    function refreshAllLevels(this: void): void {
        batch(() => {
            for (const [nameplate, plate] of active) updateIdentity(nameplate, plate);
        });
    }

    function refreshLevels(this: void, token: string): void {
        const unit = nameplateEventUnit(token);
        if (unit === undefined) return;
        if (unit === "player") {
            refreshAllLevels(); return;
        }
        refreshIdentity(unit);
    }

    useEvent("NAME_PLATE_UNIT_ADDED", unit => {
        if (!applied) return;
        const readable = nameplateEventUnit(unit);
        if (readable !== undefined) {
            pendingRemovals.delete(readable);
            present.add(readable);
            deferredDiscovery.delete(readable);
            rejected.delete(readable);
            const boundEarly = earlyAdds.delete(readable);
            if (!boundEarly) {
                discovering.set(readable, discoveryAttempts);
                if (active.has(readable)) requestRefresh(readable, "added");
                else queueUnit(readable);
            }
        }
    });
    function releaseRemovedUnit(readable: string) {
        pendingRemovals.delete(readable);
        rejected.delete(readable);
        present.delete(readable);
        discovering.delete(readable);
        deferredDiscovery.delete(readable);
        refreshUnits.delete(readable);
        earlyAdds.delete(readable);
        dirtyUnits.delete(readable);
        discoveryBacklog.delete(readable);
        waiting.delete(readable);
        if (target === readable) target = undefined;
        if (focus === readable) focus = undefined;
        const removed = release(readable);
        if (!removed.ok) scope?.nextTick(() => removed);
    }
    function confirmRemoval(readable: string, removal: number): boolean {
        if (!applied || pendingRemovals.get(readable) !== removal) return true;
        const mapped = hasNativeNameplate(readable);
        if (mapped === undefined) return false;
        if (!mapped) releaseRemovedUnit(readable);
        else {
            pendingRemovals.delete(readable);
            if (!active.has(readable)) armDiscovery(readable);
            queueUnit(readable);
        }
        return true;
    }
    function deferRemovalCheck(readable: string) {
        if (pendingRemovals.has(readable)) return;
        removalSequence += 1;
        const removal = removalSequence;
        pendingRemovals.set(readable, removal);
        scope?.nextTick(() => {
            if (!confirmRemoval(readable, removal)) {
                scheduleSlowRecovery();
            }
        }, "Next tick / confirm plate removal");
    }

    function releaseOnDriverRemove(this: void, unit: unknown) {
        if (!applied) return;
        const readable = nameplateEventUnit(unit);
        if (readable === undefined) return;
        if (!present.has(readable) && !active.has(readable)) return;
        // The global event can arrive before the driver clears its frame or after it assigned a new one.
        deferRemovalCheck(readable);
    }
    useEvent("NAME_PLATE_UNIT_REMOVED", releaseOnDriverRemove);
    function retryBlockedSlots(this: void) {
        for (const [index] of blockedSlots) {
            const frame = frames.get(index);
            if (frame === undefined || parkNameplateVisual(frame).ok) {
                blockedSlots.delete(index);
                if (pool.get(index) === undefined) frames.delete(index);
                else pool.setReady(index, frame !== undefined);
            }
        }
    }

    useEvent("PLAYER_ENTERING_WORLD", () => {
        retryBlockedSlots();
        if (applied) observeDriver();
        queueScan();
    });
    useEvent("PLAYER_REGEN_ENABLED", () => {
        const notify = adapter.onCombatEnded;
        const notified = applied && notify !== undefined ? protect(notify) : undefined;
        retryBlockedSlots();
        if (applied) observeDriver();
        const restored = retryRestores();
        for (const [unit, plate] of active) {
            if (plate.stacking === false) setupStacking(plate);
            if (nameplateEventCapturePending(plate.stock)) {
                repaintUnits.add(unit);
                dirtyUnits.add(unit);
            }
            if (nameplateLayerRestorePending(plate.stock, "auras")) muteLayer(plate.slot.index, unit, "auras", false);
            if (nameplateLayerRestorePending(plate.stock, "control") || adapter.hideStockControl?.() === true) muteLayer(plate.slot.index, unit, "control", false);
            if (nameplateLayerRestorePending(plate.stock, "cast")) muteLayer(plate.slot.index, unit, "cast", false);
        }
        readyRejected();
        resumeDiscovery();
        queueRecovery();
        if (notified?.ok === false) scope?.report(notified);
        if (!restored.ok) return restored;
    });
    function refreshStockLayout(this: void) {
        if (!applied) return;
        for (const [unit] of active) {
            repaintUnits.add(unit);
            dirtyUnits.add(unit);
        }
        if (repaintUnits.size > 0) queue();
    }
    useEvent("CVAR_UPDATE", name => {
        if (typeof name === "string" && name.toLowerCase().startsWith("nameplate")) refreshStockLayout();
    });
    function aliasUnit(alias: "target" | "focus", previous?: string): string | undefined {
        const base = protect(() => reveal(api.C_NamePlate.GetNamePlateForUnit(alias, false)) as Frame | undefined);
        const owner = base.ok && base.value !== undefined ? baseOwners.get(base.value) : undefined;
        if (owner !== undefined && !pendingRemovals.has(owner) && nameplateMatches(owner, alias)) return owner;
        const host = nameplateHost(alias);
        if (host.ok) return host.value.unit;
        if (previous !== undefined && nameplateMatches(previous, alias)) return previous;
    }

    function updateTarget(this: void) {
        if (!applied) return;
        const previous = target;
        target = aliasUnit("target", previous);
        if (target === previous) return;
        const onTargetChanged = adapter.onTargetChanged;
        if (onTargetChanged === undefined) return;
        const old = previous === undefined ? undefined : active.get(previous);
        const next = target === undefined ? undefined : active.get(target);
        if (old === undefined && next === undefined) return;
        batch(() => {
            if (old !== undefined) onTargetChanged(old.slot, false);
            if (next !== undefined) onTargetChanged(next.slot, true);
        });
    }

    function updateFocus(this: void) {
        if (applied) focus = aliasUnit("focus", focus);
    }

    useEvent("PLAYER_TARGET_CHANGED", updateTarget);
    useEvent("PLAYER_FOCUS_CHANGED", updateFocus);
    useEvent("UNIT_NAME_UPDATE", refreshIdentity);
    useEvent("UNIT_LEVEL", refreshLevels);
    useEvent("PLAYER_LEVEL_CHANGED", refreshAllLevels);
    useEvent("UNIT_CLASSIFICATION_CHANGED", refreshIdentity);
    useEvent("UNIT_FLAGS", refreshIdentity);
    useEvent("UNIT_FACTION", unit => {
        if (!applied) return;
        const readable = nameplateEventUnit(unit);
        if (readable === undefined) return;
        if (readable === "player") {
            for (const unit of present) {
                if (active.has(unit)) requestRefresh(unit, "update");
                else {
                    deferredDiscovery.delete(unit);
                    armDiscovery(unit);
                    queueUnit(unit);
                }
            }
        } else {
            const nameplate = readable === "target" ? target : readable;
            if (nameplate === undefined) return;
            if (active.has(nameplate)) requestRefresh(nameplate, "update");
            else if (present.has(nameplate)) {
                deferredDiscovery.delete(nameplate);
                armDiscovery(nameplate);
                queueUnit(nameplate);
            }
        }
    });
    useEvent("ADDON_RESTRICTION_STATE_CHANGED", () => {
        if (!applied) return;
        readyRejected();
        resumeDiscovery();
        queueRecovery();
        refreshStockLayout();
        queueScan();
        adapter.onRestrictionsChanged?.();
    });

    function slotForUnit(this: void, unit: string): Slot | undefined {
        return active.get(unit)?.slot;
    }

    function forEachActive(this: void, visit: (this: void, unit: string, slot: Slot) => void): void {
        for (const [unit, plate] of active) visit(unit, plate.slot);
    }

    scope?.onDispose(() => {
        if (applied || pendingRestore.size > 0) return deactivate();
    });
    return { slots: readonly(slots), bind, bindSurface, presentSurface, activate, deactivate, muteLayer, inspectTarget,
        slotForUnit, forEachActive, refreshIdentity, targetUnit: () => target, isActive: () => applied };
}
