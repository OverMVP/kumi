import { currentScope } from "../src/reactive-scope";
import { refreshDetails, type UnitParts } from "./unit-parts";
import type { StatusBarValue } from "../src/elements";
import { ref, runUntracked, type ReadonlyRef } from "../src/reactivity";
import { useEvent } from "./hooks";
import { api, isSecret, reveal, type SecretValue } from "./native";
import { statusBarValue } from "./status-bar";
import { isRosterUnit, useUnitOwnerChange } from "./unit-owner";

// A target change and UNIT_TARGET can be delivered before the new model has streamed in.
const portraitRetryDelay = 0.05;

export interface UnitHealthSource {
    readonly token: string;
    readonly visible: ReadonlyRef<boolean>;
    readonly health: ReadonlyRef<StatusBarValue>;
    readonly maxHealth: ReadonlyRef<StatusBarValue>;
    readonly resetKey: ReadonlyRef<number>;
}

export interface UnitModel extends UnitHealthSource {
    /** @internal */ readonly parts: UnitParts;
    readonly revision: ReadonlyRef<number>;
    setActive(this: void, active: boolean): void;
    refresh(this: void): void;
    restoreHealthRange(this: void): void;
    poll(this: void, now: number, parentVisible: boolean): void;
}

export interface UnitOptions {
    readonly active?: boolean;
    /** Relative tokens use the caller's existing clock instead of unit health events. */
    readonly pollParent?: string;
    readonly detailInterval?: number;
    onBind?(this: void): void;
    onClear?(this: void): void;
    onPoll?(this: void, now: number, unknownOwner: boolean, details: boolean): void;
    onHealthChanged?(this: void): void;
}

function reading(value: number | SecretValue<number>, minimum: number, force = false): StatusBarValue {
    if (isSecret(value)) return statusBarValue(value);
    const safe = typeof value === "number" && Number.isFinite(value) && value >= minimum ? value : minimum;
    return force ? statusBarValue(safe) : safe;
}

/** One scope owns the token and subscriptions. Share its bindings across the entire view. */
export function useUnit(this: void, token: string, options?: UnitOptions): UnitModel {
    const parent = options?.pollParent;
    const roster = isRosterUnit(token);
    const scope = currentScope();
    if (scope === undefined) throw new Error("useUnit requires an active scope");
    const parts: UnitParts = { scope, relative: parent !== undefined };
    const detailInterval = options?.detailInterval ?? 1;
    let nextDetails = 0;
    let lastOwnerSample: number | undefined;
    let retryPortraitAt: number | undefined;
    const visible = ref(false);
    const revision = ref(0);
    const health = ref<StatusBarValue>(0);
    const maxHealth = ref<StatusBarValue>(1);
    const resetKey = ref(0);
    let active = options?.active !== false;
    let inWorld = true;
    let guid: string | undefined;

    function update(reset: boolean, force = false, rangeEvent = false) {
        if (reset || parent !== undefined || rangeEvent) {
            const maximum = reading(api.UnitHealthMax(token), 1, force);
            // A redundant range notification must not interrupt an interpolating bar.
            // Secret readings are wrapped independently and never compared as numbers.
            if (rangeEvent) reset = maximum !== maxHealth.value;
            maxHealth.value = maximum;
        }
        const previous = health.value;
        health.value = reading(api.UnitHealth(token), 0);
        if (reset) resetKey.value++;
        if (parent !== undefined || reset || previous !== health.value) options?.onHealthChanged?.();
    }

    function clear() {
        if (!visible.value) return;
        guid = undefined;
        retryPortraitAt = undefined;
        visible.value = false;
        revision.value++;
        health.value = 0;
        maxHealth.value = 1;
        resetKey.value++;
        parts.power?.refresh(false);
        refreshDetails(parts, false);
        options?.onClear?.();
    }

    function bind(owner?: string) {
        guid = owner;
        revision.value++;
        if (parent !== undefined) {
            const now = api.GetTime();
            lastOwnerSample = now;
            nextDetails = now + detailInterval;
            if (parts.portrait !== undefined) retryPortraitAt = now + portraitRetryDelay;
        }
        options?.onBind?.();
        parts.power?.refresh(true);
        refreshDetails(parts, true);
        update(true);
        visible.value = true;
    }

    function refresh(this: void) {
        if (
            !active ||
            !inWorld ||
            (parent !== undefined && !reveal(api.UnitExists(parent))) ||
            !reveal(api.UnitExists(token))
        ) {
            clear();
            return;
        }
        bind(parent === undefined && !roster ? undefined : reveal(api.UnitGUID(token)));
    }

    function poll(this: void, now: number, parentVisible: boolean, ownerEvent = false) {
        if (!active || !inWorld || parent === undefined) return;
        if (!parentVisible || !reveal(api.UnitExists(token))) {
            clear();
            return;
        }
        const current = reveal(api.UnitGUID(token));
        if (!visible.value || current !== guid) {
            bind(current);
            return;
        }
        // The parent change and its UNIT_TARGET notification can describe the same
        // occupant in one client frame. Always check existence and GUID before sharing.
        if (ownerEvent && current !== undefined) {
            if (lastOwnerSample === now) return;
            lastOwnerSample = now;
        }
        // A restricted GUID cannot establish continuity across samples.
        const details = now >= nextDetails;
        if (details) {
            nextDetails = now + detailInterval;
            retryPortraitAt = undefined;
            refreshDetails(parts, true);
        } else if (retryPortraitAt !== undefined && now >= retryPortraitAt) {
            // SetPortraitTexture can succeed with a blank texture. Retry only the portrait
            // once on the existing relative clock, after verifying the current owner.
            retryPortraitAt = undefined;
            parts.portrait?.refresh(true);
        }
        options?.onPoll?.(now, current === undefined, details);
        parts.power?.poll(current === undefined, details);
        update(current === undefined);
    }

    function restoreHealthRange(this: void) {
        if (!active || !inWorld) return;
        if (visible.value) update(true, true);
        else refresh();
    }

    function setActive(this: void, value: boolean) {
        active = value;
        refresh();
    }

    useEvent("PLAYER_ENTERING_WORLD", () => {
        inWorld = true;
        refresh();
    });
    useEvent("PLAYER_LEAVING_WORLD", () => {
        inWorld = false;
        clear();
    });
    function ownerChanged(this: void) {
        if (roster && parent === undefined) {
            if (!active || !inWorld || !reveal(api.UnitExists(token))) return clear();
            // Unrelated roster changes must not restart health interpolation.
            const occupant = reveal(api.UnitGUID(token));
            if (occupant === undefined || occupant !== guid) bind(occupant);
            return;
        }
        // PLAYER_TARGET_CHANGED followed by UNIT_TARGET can resolve to the same relative.
        // Keep its meters current, but only a readable GUID can prove continuity.
        if (parent === undefined || !visible.value) return refresh();
        if (!reveal(api.UnitExists(parent))) return clear();
        if (guid === undefined) return refresh();
        poll(api.GetTime(), true, true);
    }
    useUnitOwnerChange(token, ownerChanged, clear);
    if (parent === undefined) {
        const filter = { unit: token };
        useEvent(
            "UNIT_HEALTH",
            () => {
                if (visible.value) update(false);
            },
            filter,
        );
        useEvent(
            "UNIT_MAXHEALTH",
            () => {
                if (visible.value) update(false, false, true);
            },
            filter,
        );
    }
    if (active) {
        const initial = runUntracked(refresh, scope.protect);
        if (!initial.ok) throw new Error(initial.reason);
    }
    return {
        token,
        parts,
        visible,
        revision,
        health,
        maxHealth,
        resetKey,
        setActive,
        refresh,
        poll,
        restoreHealthRange,
    };
}

/** A token starts a standalone model. An existing model shares all reads and subscriptions. */
export function useUnitHealth(this: void, unit: UnitHealthSource | string): UnitHealthSource {
    return typeof unit === "string" ? useUnit(unit) : unit;
}
