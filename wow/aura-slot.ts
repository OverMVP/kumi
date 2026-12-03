import { fail, ok, type Failure, type Result } from "../src/result";
import type { AuraButton } from "./aura-container";
import { ensureAuraContainerAddon } from "./aura-container-addon";
import type { Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, isSecret } from "./native";
import { protect } from "./protect";

type SpellIDs = Readonly<Partial<Record<number, true>>>;

export interface AuraSlotOptions {
    readonly filter: string;
    readonly frameLevel: number;
    /** Bind a stable unit immediately after declaring the slot on a visible host. */
    readonly initialUnit?: string;
    readonly sort?: "ExpirationOnly";
    readonly direction?: "Reverse";
    readonly candidateFilters?: {
        readonly includeSpellIDs?: SpellIDs;
        readonly excludeSpellIDs?: SpellIDs;
    };
    /** Clear the native assignment before rebinding a mutable unit token or disabling it. */
    readonly clearBeforeRebind?: true;
    readonly initializeFrame: (this: void, button: AuraButton) => Result<void> | void;
    /** Handle a reread in the host. Return false to use the native update. */
    reread?(this: void, frame: Frame): boolean;
    /** Observe a successful activation. */
    onActivated?(this: void, frame: Frame, unit: string): void;
}

export interface AuraSlot {
    readonly frame: Frame;
    /** Bind and reread even when the new occupant uses the same unit token. */
    activate(this: void, unit: string): Result<void>;
    /** Refresh an active slot without binding its unit again. */
    reread(this: void): Result<void>;
    disable(this: void): Result<void>;
    retire(this: void): Result<void>;
}

interface NativeSlotOptions {
    sortMethod?: number;
    sortDirection?: number;
    candidateFilters?: AuraSlotOptions["candidateFilters"];
    initializeFrame(this: void, button: AuraButton): void;
}

type NativeContainer = Frame & {
    AddAuraSlot?(this: object, key: string, filter: string, options: NativeSlotOptions): void;
    SetAuraSlotEnabled?(this: object, key: string, enabled: boolean): void;
    SetUnit(this: object, unit: string): void;
    SetEnabled(this: object, enabled: boolean): void;
    UpdateAllAuras?(this: object): void;
};

type Create = (this: void, kind: "AuraContainer", name: undefined, parent: Frame,
    template: "CustomAuraContainerTemplate") => NativeContainer | undefined;

const noUnit = "none";

export function createAuraSlot(parent: Frame, options: AuraSlotOptions): Result<AuraSlot> {
    const { initialUnit } = options;
    if (isSecret(initialUnit) || initialUnit === "" || initialUnit === noUnit) return fail("Invalid initial aura unit token");
    const loaded = ensureAuraContainerAddon();
    if (!loaded.ok) return loaded;
    const create = rawField<Create>(api, "CreateFrame");
    if (create === undefined) return fail("Native aura slots are unavailable");
    const created = protect(() => create("AuraContainer", undefined, parent, "CustomAuraContainerTemplate"));
    if (!created.ok) return created;
    if (created.value === undefined) return fail("The client did not create the aura slot");
    const container = created.value;
    const sortMethods = rawField<Partial<Record<NonNullable<AuraSlotOptions["sort"]>, number>>>(api, "AuraContainerSortMethod");
    const sortDirections = rawField<Partial<Record<NonNullable<AuraSlotOptions["direction"]>, number>>>(api, "AuraContainerSortDirection");

    const { reread: requestReread, onActivated } = options;

    let active = false;
    let retired = false;
    let registered = false;
    let slotEnabled = true;
    let boundUnit: string | undefined;
    let initializationFailure: Failure | undefined;

    function setSlotEnabled(this: void, enabled: boolean): Result<void> {
        if (!registered || slotEnabled === enabled) return ok(undefined);
        const changed = protect(() => {
            if (container.SetAuraSlotEnabled === undefined) return false;
            container.SetAuraSlotEnabled("Aura", enabled);
            return true;
        });
        if (!changed.ok) return changed;
        if (changed.value) slotEnabled = enabled;
        else if (options.clearBeforeRebind === true) return fail("Native aura slot assignment cannot be cleared");
        return ok(undefined);
    }

    function hideContainer(this: void): Result<void> {
        active = false;
        const stopped = protect(() => container.SetEnabled(false));
        const hidden = protect(() => container.Hide());
        return stopped.ok ? hidden : stopped;
    }

    function disable(this: void): Result<void> {
        const cleared = options.clearBeforeRebind === true ? setSlotEnabled(false) : ok(undefined);
        const hidden = hideContainer();
        return cleared.ok ? hidden : cleared;
    }

    function retire(this: void): Result<void> {
        retired = true;
        // Release the assignment while the native slot still owns visibility and animation playback.
        const cleared = setSlotEnabled(false);
        if (cleared.ok) registered = false;
        const disabled = hideContainer();
        const released = protect(() => container.SetUnit(noUnit));
        return !cleared.ok ? cleared : disabled.ok ? released : disabled;
    }

    function reread(this: void): Result<void> {
        if (retired) return fail("Aura slot is retired");
        if (!active) return ok(undefined);

        const handled = requestReread === undefined ? undefined : protect(() => requestReread(container));
        const refresh = container.UpdateAllAuras;
        const updated = handled?.ok && handled.value ? ok(undefined)
            : refresh === undefined ? fail("Native aura slot refresh is unavailable") : protect(() => refresh.call(container));
        if (initializationFailure !== undefined) {
            disable();
            return initializationFailure;
        }
        return updated;
    }

    function activate(this: void, unit: string): Result<void> {
        if (retired) return fail("Aura slot is retired");
        if (isSecret(unit) || unit === "" || unit === noUnit) return fail("Invalid aura unit token");
        if (initializationFailure !== undefined) {
            disable();
            return initializationFailure;
        }

        active = false;
        const cleared = options.clearBeforeRebind === true ? setSlotEnabled(false) : ok(undefined);
        if (!cleared.ok) {
            hideContainer();
            return cleared;
        }
        const bound = protect(() => {
            if (boundUnit === unit || options.clearBeforeRebind === true) container.SetUnit(noUnit);
            container.SetUnit(unit);
            boundUnit = unit;
        });
        const enabled = bound.ok && options.clearBeforeRebind === true ? setSlotEnabled(true) : bound;
        const armed = enabled.ok ? protect(() => {
            container.SetEnabled(true);
            container.Show();
        }) : enabled;
        if (!armed.ok || initializationFailure !== undefined) {
            disable();
            return initializationFailure ?? armed;
        }
        active = true;
        const refreshed = reread();
        if (!refreshed.ok) {
            disable();
            return fail("Aura slot refresh failed: " + refreshed.reason);
        }
        if (onActivated !== undefined) protect(() => onActivated(container, unit));
        return ok(undefined);
    }

    if (initialUnit === undefined) {
        const idle = disable();
        if (!idle.ok) {
            retire();
            return idle;
        }
    }
    const configured = protect(() => {
        if (container.AddAuraSlot === undefined
            || (options.clearBeforeRebind === true && container.SetAuraSlotEnabled === undefined)) return false;
        // The native flow can resize the container independently of the slot's artwork.
        container.SetPoint("CENTER", parent, "CENTER");
        container.SetSize(1, 1);
        container.SetFrameLevel(options.frameLevel);
        container.AddAuraSlot("Aura", options.filter, {
            sortMethod: options.sort === undefined ? undefined : sortMethods?.[options.sort],
            sortDirection: options.direction === undefined ? undefined : sortDirections?.[options.direction],
            candidateFilters: options.candidateFilters,
            initializeFrame: button => {
                if (retired || initializationFailure !== undefined) return;
                const result = protect(() => options.initializeFrame(button));
                if (!result.ok) initializationFailure = result;
                else if (result.value?.ok === false) initializationFailure = result.value;
            },
        });
        registered = true;
        return true;
    });
    if (!configured.ok || !configured.value || initializationFailure !== undefined) {
        retire();
        if (!configured.ok) return configured;
        return initializationFailure ?? fail("Native aura slots are unavailable");
    }
    if (initialUnit !== undefined) {
        const started = activate(initialUnit);
        if (!started.ok) {
            retire();
            return fail("Initial aura slot activation failed: " + started.reason);
        }
    }
    return ok({ frame: container, activate, reread, disable, retire });
}
