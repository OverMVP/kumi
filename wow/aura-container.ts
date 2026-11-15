import { fail, ok, type Failure, type Result } from "../src/result";
import type { AuraDispelTarget } from "./aura-button";
import type { FontString, Frame, FrameMap, FrameParent, Texture } from "./frames";
import { rawField, weakKeys } from "./lua-table";
import { api, isSecret } from "./native";
import { protect } from "./protect";

export type AuraButton = Frame & AuraDispelTarget & {
    SetIcon?(this: object, texture: Texture): void;
    SetDurationCooldown?(this: object, cooldown: FrameMap["Cooldown"]): void;
    SetApplicationCount?(this: object, text: FontString): void;
    SetTooltipAnchorPoint?(this: object, anchor: "ANCHOR_BOTTOMRIGHT", x: number, y: number): void;
};

type AuraSpellIDs = Readonly<Partial<Record<number, true>>>;
type AuraDispelTypes = Readonly<Partial<Record<"Magic" | "Curse" | "Poison" | "Disease" | "Bleed" | "Enrage", true>>>;

export interface AuraCandidateFilters {
    readonly includeSpellIDs?: AuraSpellIDs;
    readonly excludeSpellIDs?: AuraSpellIDs;
    readonly includeDispelTypes?: AuraDispelTypes;
    readonly excludeDispelTypes?: AuraDispelTypes;
    readonly maxDuration?: number;
    readonly isBossAura?: boolean;
    readonly isRoleAura?: boolean;
    readonly isPriorityAura?: boolean;
    readonly isFromPlayerOrPlayerPet?: boolean;
}

export interface AuraContainerSlot {
    readonly key: string;
    readonly filter: string;
    readonly candidateFilters?: AuraCandidateFilters;
    readonly templates?: readonly string[];
    readonly initializeFrame: (this: void, button: AuraButton) => void;
}

export interface AuraContainerGroup extends AuraContainerSlot {
    readonly maxFrameCount: number;
    readonly sort?: "BigDefensive" | "ExpirationOnly" | "UnitFrameDebuff";
    readonly sortDirection?: "Normal" | "Reverse";
}

export interface AuraContainerOptions {
    readonly anchor: Parameters<Frame["SetPoint"]>[0];
    readonly grow?: readonly ["Left" | "Right", "Up" | "Down"];
    readonly lineWidth?: number;
    readonly size: number;
    readonly cellWidth?: number;
    readonly gap: number;
    readonly groups: readonly AuraContainerGroup[];
    readonly slots?: readonly AuraContainerSlot[];
    /** Schedule each build step separately. A step returns true when it needs another turn. */
    defer?(this: void, frame: Frame, step: (this: void) => true | undefined): (this: void) => void;
    onBuildFailure?(this: void, failure: Failure): void;
    onReusedFrame?(this: void): void;
    /** Request the aura reread through the host. A false result uses the unit rebind fallback. */
    reread?(this: void, frame: Frame): boolean;
    /** Observe a successful native activation. */
    onActivated?(this: void, frame: Frame, unit: string): void;
}

export interface AuraContainer {
    readonly frame: Frame;
    /** Register a fixed aura slot on this display. */
    addSlot(this: void, slot: AuraContainerSlot): Result<void>;
    /** Force a reread when a new occupant uses the same unit token. */
    activate(this: void, unit: string, force?: boolean): Result<void>;
    /** Hide the display and keep its native groups and slots for reuse. */
    disable(this: void): Result<void>;
    /** Release the native groups and slots and prevent further activation. */
    retire(this: void): Result<void>;
}

interface FlowDirection {
    Left?: number;
    Right?: number;
    Up?: number;
    Down?: number;
}

interface FlowLayoutAxis {
    Horizontal?: number;
}

interface NativeSlotOptions {
    candidateFilters?: AuraCandidateFilters;
    templateNames?: readonly string[];
    initializeFrame(this: void, button: AuraButton): void;
}

interface NativeGroupOptions extends NativeSlotOptions {
    maxFrameCount: number;
    sortMethod?: number;
    sortDirection?: number;
    layout: {
        elementWidth: number;
        elementHeight: number;
        elementSpacing: number;
        elementSpacingX: number;
        elementSpacingY: number;
        lineSpacing: number;
        layoutIndex: number;
    };
}

type NativeContainer = Frame & {
    AddAuraGroup?(this: object, key: string, filter: string, options: NativeGroupOptions): void;
    AddAuraSlot?(this: object, key: string, filter: string, options: NativeSlotOptions): void;
    SetFlowLayoutAxis?(this: object, axis: number): void;
    SetFlowLayoutAnchorPoint(this: object, point: AuraContainerOptions["anchor"]): void;
    SetFlowLayoutGrowthDirection(this: object, primary: number, secondary: number): void;
    SetFlowLayoutMaximumLineSize?(this: object, width: number): void;
    SetUnit(this: object, unit: string): void;
    SetEnabled(this: object, enabled: boolean): void;
    UpdateAllAuras?(this: object): void;
    SetAuraGroupMaxFrameCount?(this: object, key: string, count: number): void;
    SetAuraGroupEnabled?(this: object, key: string, enabled: boolean): void;
    SetAuraSlotEnabled?(this: object, key: string, enabled: boolean): void;
};

type Create = (this: void, kind: "AuraContainer", name: undefined, parent: FrameParent,
    template: "CustomAuraContainerTemplate") => NativeContainer | undefined;

declare function rawget(this: void, table: object, key: AuraButton): true | undefined;
declare function rawset(this: void, table: object, key: AuraButton, value: true): void;

const noUnit = "none";

export function createAuraContainer(parent: FrameParent, options: AuraContainerOptions): Result<AuraContainer> {
    const { anchor, defer, gap, groups, lineWidth, onActivated, onBuildFailure, onReusedFrame, reread, size,
        cellWidth = size, slots = [] } = options;
    const hasGroups = groups.length > 0;
    if (!Number.isFinite(size) || size <= 0 || !Number.isFinite(cellWidth) || cellWidth <= 0 || !Number.isFinite(gap) || gap < 0) {
        return fail("Invalid aura layout dimensions");
    }
    if (lineWidth !== undefined && (!Number.isFinite(lineWidth) || lineWidth <= 0)) return fail("Invalid aura line width");
    if (!hasGroups && slots.length === 0) return fail("An aura container needs at least one group or slot");
    const uniqueKeys = new Set<string>();
    for (const { key, filter, maxFrameCount } of groups) {
        if (key === "" || filter === "" || !Number.isInteger(maxFrameCount) || maxFrameCount <= 0) {
            return fail("Invalid aura group");
        }
        if (uniqueKeys.has(key)) return fail("Duplicate aura group " + key);
        uniqueKeys.add(key);
    }
    for (const { key, filter } of slots) {
        if (key === "" || filter === "") return fail("Invalid aura slot");
        if (uniqueKeys.has(key)) return fail("Duplicate aura slot " + key);
        uniqueKeys.add(key);
    }

    const create = rawField<Create>(api, "CreateFrame");
    const anchorUtil = rawField<{ FlowDirection?: FlowDirection; FlowLayoutAxis?: FlowLayoutAxis }>(api, "AnchorUtil");
    const direction = anchorUtil?.FlowDirection ?? rawField<FlowDirection>(api, "FlowDirection");
    const axis = anchorUtil?.FlowLayoutAxis ?? rawField<FlowLayoutAxis>(api, "FlowLayoutAxis");
    const defaultHorizontal = anchor === "TOPRIGHT" || anchor === "RIGHT" || anchor === "BOTTOMRIGHT" ? "Left" : "Right";
    const [growX, growY] = options.grow ?? [defaultHorizontal, "Down"];
    const horizontal = direction?.[growX];
    const vertical = direction?.[growY];
    if (create === undefined || (hasGroups && (horizontal === undefined || vertical === undefined))) {
        return fail("Native aura layout is unavailable");
    }
    const sortMethods = rawField<Partial<Record<NonNullable<AuraContainerGroup["sort"]>, number>>>(api, "AuraContainerSortMethod");
    const sortDirections = rawField<{ Normal?: number; Reverse?: number }>(api, "AuraContainerSortDirection");

    const created = protect(() => create("AuraContainer", undefined, parent, "CustomAuraContainerTemplate"));
    if (!created.ok) return created;
    if (created.value === undefined) return fail("The client did not create the aura container");
    const container = created.value;

    const registered: string[] = [];
    const registeredSlots = new Set<string>();
    const initialized = weakKeys({});
    let initializationFailure: Failure | undefined;
    let boundUnit: string | undefined;
    let active = false;
    let disabled = false;
    let retired = false;
    let released = false;
    let building = defer !== undefined;
    let cancelBuild: ((this: void) => void) | undefined;
    let pendingActivation: { unit: string; force: boolean } | undefined;
    let refreshQueued = false;
    let refreshPending = false;

    function disable(this: void): Result<void> {
        pendingActivation = undefined;
        refreshPending = false;
        active = false;
        if (disabled) return ok(undefined);
        const stopped = protect(() => container.SetEnabled(false));
        const hidden = protect(() => container.Hide());
        disabled = stopped.ok && hidden.ok;
        return stopped.ok ? hidden : stopped;
    }

    function retire(this: void): Result<void> {
        if (released) return ok(undefined);
        retired = true;
        building = false;
        let result = disable();
        function release(run: (this: void) => void) {
            const attempt = protect(run);
            if (result.ok) result = attempt;
        }
        const cancel = cancelBuild;
        if (cancel !== undefined) release(() => {
            cancel();
            cancelBuild = undefined;
        });
        for (const key of registered) {
            release(() => container.SetAuraGroupMaxFrameCount?.(key, 0));
            release(() => container.SetAuraGroupEnabled?.(key, false));
        }
        for (const key of registeredSlots) release(() => container.SetAuraSlotEnabled?.(key, false));
        release(() => container.SetUnit(noUnit));
        released = result.ok;
        return result;
    }

    function refreshVisibility(this: void) {
        refreshQueued = false;
        if (!refreshPending || !active || retired) return;
        refreshPending = false;
        const refreshed = protect(() => {
            container.Hide();
            if (active && !retired) container.Show();
        });
        if (!refreshed.ok) disable();
    }

    function activate(this: void, unit: string, force = false): Result<void> {
        if (retired) return fail("Aura container is retired");
        if (initializationFailure !== undefined) {
            disable();
            return initializationFailure;
        }
        if (isSecret(unit) || unit === "" || unit === noUnit) return fail("Invalid aura unit token");
        if (building) {
            const preserveForce = pendingActivation?.unit === unit && pendingActivation.force;
            pendingActivation = { unit, force: force || preserveForce };
            return ok(undefined);
        }
        if (active && boundUnit === unit && !force) return ok(undefined);

        const armed = protect(() => {
            if (unit !== boundUnit) {
                boundUnit = undefined;
                container.SetUnit(unit);
                boundUnit = unit;
            }
            if (!active) {
                disabled = false;
                container.SetEnabled(true);
                container.Show();
            }
        });
        if (!armed.ok) {
            disable();
            return armed;
        }

        const updated = protect(() => {
            if (reread !== undefined) return reread(container);
            if (container.UpdateAllAuras === undefined) return false;
            container.UpdateAllAuras();
            return true;
        });
        if (!updated.ok || !updated.value) {
            const rebound = protect(() => {
                boundUnit = undefined;
                container.SetUnit(noUnit);
                container.SetUnit(unit);
                boundUnit = unit;
                if (!refreshQueued) {
                    api.C_Timer.After(0, refreshVisibility);
                    refreshQueued = true;
                }
                refreshPending = true;
            });
            if (!rebound.ok) {
                disable();
                return rebound;
            }
        } else {
            refreshPending = false;
        }

        if (initializationFailure !== undefined) {
            disable();
            return initializationFailure;
        }
        active = true;
        if (onActivated !== undefined) protect(() => onActivated(container, unit));
        return ok(undefined);
    }

    const idle = disable();
    if (!idle.ok) {
        retire();
        return idle;
    }
    const configured = protect(() => {
        const add = hasGroups ? container.AddAuraGroup : undefined;
        if (hasGroups && add === undefined) return undefined;
        container.SetUnit(noUnit);
        if (hasGroups && horizontal !== undefined && vertical !== undefined) {
            container.SetFlattensRenderLayers?.(true);
            if (axis?.Horizontal !== undefined) container.SetFlowLayoutAxis?.(axis.Horizontal);
            container.SetFlowLayoutAnchorPoint(anchor);
            container.SetFlowLayoutGrowthDirection(horizontal, vertical);
            if (lineWidth !== undefined) container.SetFlowLayoutMaximumLineSize?.(lineWidth);
        }
        container.SetPoint(anchor, parent, anchor);
        return { add };
    });
    if (!configured.ok || configured.value === undefined) {
        retire();
        return configured.ok ? fail("Native aura groups are unavailable") : configured;
    }
    const add = configured.value.add;

    function registerGroup(group: AuraContainerGroup): Result<void> {
        if (add === undefined) return fail("Native aura groups are unavailable");
        const { candidateFilters, filter, initializeFrame, key, maxFrameCount, sort, sortDirection, templates } = group;
        registered.push(key);
        const added = protect(() => add.call(container, key, filter, {
            maxFrameCount,
            candidateFilters,
            templateNames: templates,
            sortMethod: sort !== undefined ? sortMethods?.[sort] : undefined,
            sortDirection: sortDirection !== undefined ? sortDirections?.[sortDirection] : undefined,
            initializeFrame: button => {
                if (retired || initializationFailure !== undefined) return;
                if (rawget(initialized, button) === true) {
                    if (onReusedFrame !== undefined) protect(onReusedFrame);
                    return;
                }
                rawset(initialized, button, true);
                const result = protect(() => initializeFrame(button));
                if (!result.ok) initializationFailure = result;
            },
            layout: {
                elementWidth: cellWidth,
                elementHeight: size,
                elementSpacing: gap,
                elementSpacingX: gap,
                elementSpacingY: gap,
                lineSpacing: gap,
                layoutIndex: registered.length,
            },
        }));
        return added.ok ? initializationFailure ?? added : added;
    }

    function rollbackSlot(this: void, key: string): void {
        const stopped = protect(() => {
            if (container.SetAuraSlotEnabled === undefined) return false;
            container.SetAuraSlotEnabled(key, false);
            return true;
        });
        if (stopped.ok && stopped.value) registeredSlots.delete(key);
    }

    function registerSlot(this: void, slot: AuraContainerSlot, required: boolean): Result<void> {
        const { candidateFilters, filter, initializeFrame, key, templates } = slot;
        let slotFailure: Failure | undefined;
        let registering = true;
        const added = protect(() => {
            if (container.AddAuraSlot === undefined) return fail("Native aura slots are unavailable");
            // The client can disable a slot, but exposes no way to remove its key.
            uniqueKeys.add(key);
            registeredSlots.add(key);
            container.AddAuraSlot(key, filter, {
                candidateFilters,
                templateNames: templates,
                initializeFrame: button => {
                    if (retired || slotFailure !== undefined) return;
                    if (rawget(initialized, button) === true) {
                        if (onReusedFrame !== undefined) protect(onReusedFrame);
                        return;
                    }
                    rawset(initialized, button, true);
                    const styled = protect(() => initializeFrame(button));
                    if (styled.ok) return;
                    slotFailure = styled;
                    if (registering) return;
                    if (required) {
                        initializationFailure ??= styled;
                    } else {
                        // Leave the native initializer before changing the slot's enabled state.
                        protect(() => api.C_Timer.After(0, () => {
                            if (!retired) rollbackSlot(key);
                        }));
                    }
                },
            });
            return slotFailure ?? ok(undefined);
        });
        registering = false;
        const result = added.ok ? added.value : added;
        if (!result.ok && registeredSlots.has(key)) {
            slotFailure = result;
            rollbackSlot(key);
        }
        return result;
    }

    function addSlot(this: void, slot: AuraContainerSlot): Result<void> {
        if (retired) return fail("Aura container is retired");
        if (slot.key === "" || slot.filter === "") return fail("Invalid aura slot");
        if (uniqueKeys.has(slot.key)) return fail("Duplicate aura slot " + slot.key);
        return registerSlot(slot, false);
    }

    const auraContainer: AuraContainer = { frame: container, addSlot, activate, disable, retire };
    if (defer === undefined) {
        for (const group of groups) {
            const added = registerGroup(group);
            if (!added.ok) {
                retire();
                return added;
            }
        }
        for (const slot of slots) {
            const added = registerSlot(slot, true);
            if (!added.ok) {
                retire();
                return added;
            }
        }
        return ok(auraContainer);
    }

    let scheduling = true;
    let registeredSlotCount = 0;
    let buildFailure: Failure | undefined;
    function failBuild(this: void, failure: Failure): undefined {
        retire();
        if (scheduling) buildFailure = failure;
        else if (onBuildFailure !== undefined) protect(() => onBuildFailure(failure));
        return undefined;
    }

    function buildStep(this: void): true | undefined {
        if (!building) return undefined;
        if (initializationFailure !== undefined) return failBuild(initializationFailure);
        const group = groups[registered.length];
        if (group !== undefined) {
            const added = registerGroup(group);
            if (!added.ok) return failBuild(added);
            return building ? true : undefined;
        }
        const slot = slots[registeredSlotCount];
        if (slot !== undefined) {
            registeredSlotCount++;
            const added = registerSlot(slot, true);
            if (!added.ok) return failBuild(added);
            return building ? true : undefined;
        }

        building = false;
        const pending = pendingActivation;
        pendingActivation = undefined;
        if (pending !== undefined) {
            const activated = activate(pending.unit, pending.force);
            if (!activated.ok) return failBuild(activated);
        }
        cancelBuild = undefined;
        return undefined;
    }

    const scheduled = protect(() => defer(container, buildStep));
    scheduling = false;
    if (!scheduled.ok) {
        retire();
        return buildFailure ?? scheduled;
    }
    if (building) cancelBuild = scheduled.value;
    if (buildFailure !== undefined) {
        // A host may run the step before returning its cancellation handle.
        protect(scheduled.value);
        return buildFailure;
    }
    return ok(auraContainer);
}
