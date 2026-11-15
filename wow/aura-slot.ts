import { fail, ok, type Failure, type Result } from "../src/result";
import type { AuraButton } from "./aura-container";
import type { Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, isSecret } from "./native";
import { protect } from "./protect";

type SpellIDs = Readonly<Partial<Record<number, true>>>;

export interface AuraSlotOptions {
    readonly filter: string;
    readonly frameLevel: number;
    readonly sort?: "ExpirationOnly";
    readonly direction?: "Reverse";
    readonly candidateFilters?: {
        readonly includeSpellIDs?: SpellIDs;
        readonly excludeSpellIDs?: SpellIDs;
    };
    readonly initializeFrame: (this: void, button: AuraButton) => void;
}

export interface AuraSlot {
    /** Bind and reread even when the new occupant uses the same unit token. */
    activate(this: void, unit: string): Result<void>;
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
    SetUnit(this: object, unit: string): void;
    SetEnabled(this: object, enabled: boolean): void;
    UpdateAllAuras?(this: object): void;
};

type Create = (this: void, kind: "AuraContainer", name: undefined, parent: Frame,
    template: "CustomAuraContainerTemplate") => NativeContainer | undefined;

const noUnit = "none";

export function createAuraSlot(parent: Frame, options: AuraSlotOptions): Result<AuraSlot> {
    const create = rawField<Create>(api, "CreateFrame");
    if (create === undefined) return fail("Native aura slots are unavailable");
    const created = protect(() => create("AuraContainer", undefined, parent, "CustomAuraContainerTemplate"));
    if (!created.ok) return created;
    if (created.value === undefined) return fail("The client did not create the aura slot");
    const container = created.value;
    const sortMethods = rawField<Partial<Record<NonNullable<AuraSlotOptions["sort"]>, number>>>(api, "AuraContainerSortMethod");
    const sortDirections = rawField<Partial<Record<NonNullable<AuraSlotOptions["direction"]>, number>>>(api, "AuraContainerSortDirection");

    let retired = false;
    let initializationFailure: Failure | undefined;

    function disable(this: void): Result<void> {
        const stopped = protect(() => container.SetEnabled(false));
        const hidden = protect(() => container.Hide());
        return stopped.ok ? hidden : stopped;
    }

    function retire(this: void): Result<void> {
        retired = true;
        const disabled = disable();
        const released = protect(() => container.SetUnit(noUnit));
        return disabled.ok ? released : disabled;
    }

    function activate(this: void, unit: string): Result<void> {
        if (retired) return fail("Aura slot is retired");
        if (isSecret(unit) || unit === "" || unit === noUnit) return fail("Invalid aura unit token");
        if (initializationFailure !== undefined) {
            disable();
            return initializationFailure;
        }

        const armed = protect(() => {
            container.SetUnit(noUnit);
            container.SetUnit(unit);
            container.SetEnabled(true);
            container.Show();
        });
        if (!armed.ok || initializationFailure !== undefined) {
            disable();
            return initializationFailure ?? armed;
        }
        // Rebinding also refreshes clients that lack UpdateAllAuras.
        protect(() => container.UpdateAllAuras?.());
        if (initializationFailure !== undefined) {
            disable();
            return initializationFailure;
        }
        return ok(undefined);
    }

    const idle = disable();
    if (!idle.ok) {
        retire();
        return idle;
    }
    const configured = protect(() => {
        if (container.AddAuraSlot === undefined) return false;
        container.SetAllPoints(parent);
        container.SetFrameLevel(options.frameLevel);
        container.SetUnit(noUnit);
        container.AddAuraSlot("Aura", options.filter, {
            sortMethod: options.sort === undefined ? undefined : sortMethods?.[options.sort],
            sortDirection: options.direction === undefined ? undefined : sortDirections?.[options.direction],
            candidateFilters: options.candidateFilters,
            initializeFrame: button => {
                if (retired || initializationFailure !== undefined) return;
                const result = protect(() => options.initializeFrame(button));
                if (!result.ok) initializationFailure = result;
            },
        });
        return true;
    });
    if (!configured.ok || !configured.value || initializationFailure !== undefined) {
        retire();
        if (!configured.ok) return configured;
        return initializationFailure ?? fail("Native aura slots are unavailable");
    }
    return ok({ activate, disable, retire });
}
