import type { OwnedReadonlyArray } from "../src/owned-collections";
import { devBuild } from "../src/dev-build";
import { devViewTiming } from "./dev-mark";
import { frameTiming } from "./frame-timing";
import { fail, ok, type Failure, type Result } from "../src/result";
import type { AuraDispelTarget } from "./aura-button";
import type { FontString, Frame, FrameMap, FrameParent, Texture } from "./frames";
import { rawField, weakKeys } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { canWriteRegion } from "./frame-access";
import { protect } from "./protect";

export type AuraButton = Frame & AuraDispelTarget & {
    SetIcon?(this: object, texture: Texture): void;
    SetDurationCooldown?(this: object, cooldown: FrameMap["Cooldown"]): void;
    SetApplicationCount?(this: object, text: FontString): void;
    SetDurationText?: Parameters<typeof import("./aura-countdown").bindAuraDurationText>[0]["SetDurationText"];
    SetTooltipAnchorPoint?(this: object, anchor: "ANCHOR_BOTTOMRIGHT", x: number, y: number): void;
};

type AuraSpellIDs = Readonly<Partial<Record<number, true>>>;
type AuraDispelTypes = Readonly<Partial<Record<"Magic" | "Curse" | "Poison" | "Disease" | "Bleed" | "Enrage" | "", true>>>;

export interface AuraCandidateFilters {
    /** AuraUtil.AuraUpdateChangedType on a container using the ProcessAura policy. */
    readonly processedAuraType?: number;
    readonly includeSpellIDs?: AuraSpellIDs;
    readonly excludeSpellIDs?: AuraSpellIDs;
    readonly includeDispelTypes?: AuraDispelTypes;
    readonly excludeDispelTypes?: AuraDispelTypes;
    readonly maxDuration?: number;
    readonly isBossAura?: boolean;
    readonly isRoleAura?: boolean;
    readonly isPriorityAura?: boolean;
    readonly isFromPlayerOrPlayerPet?: boolean;
    readonly isStealable?: boolean;
    readonly isNameplateOnly?: boolean;
    readonly nameplateShowAll?: boolean;
    readonly nameplateShowPersonal?: boolean;
}

/** Read the client's enum instead of assuming its numbering across game versions. */
export function readProcessedAuraTypes(this: void) {
    const policy = reveal(rawField<{ ProcessAura?: number; None?: number }>(api, "CustomAuraContainerAuraProcessingPolicy"));
    if (reveal(policy?.ProcessAura) === undefined || reveal(policy?.None) === undefined) return;
    const util = reveal(rawField<{ AuraUpdateChangedType?: { Buff?: number; Debuff?: number; Dispel?: number } }>(api, "AuraUtil"));
    const types = reveal(util?.AuraUpdateChangedType);
    const buff = reveal(types?.Buff);
    const debuff = reveal(types?.Debuff);
    const dispel = reveal(types?.Dispel);
    if (typeof buff === "number" && typeof debuff === "number" && typeof dispel === "number") return { buff, debuff, dispel };
}

export interface AuraGroupFilter {
    readonly key: string;
    readonly filter: string;
    readonly candidateFilters?: AuraCandidateFilters;
}

export interface AuraContainerSlot extends AuraGroupFilter {
    readonly templates?: readonly string[];
    readonly initializeFrame: (this: void, button: AuraButton) => void;
}

export interface AuraContainerGroup extends AuraContainerSlot {
    readonly maxFrameCount: number;
    /** Start on the next row or column when this group has visible auras. */
    readonly forceNewLine?: boolean;
    readonly sort?: AuraGroupSort;
    readonly sortDirection?: "Normal" | "Reverse";
}

export type AuraGroupSort = "Default" | "BigDefensive" | "ExpirationOnly" | "UnitFrameDebuff" | "ImportantOnly";

export interface AuraContainerOptions {
    readonly processAura?: boolean;
    readonly anchor: Parameters<Frame["SetPoint"]>[0];
    readonly grow?: readonly ["Left" | "Right", "Up" | "Down"];
    readonly lineWidth?: number;
    /** Set the unit before registering groups and slots while the display is hidden. */
    readonly initialUnit?: string;
    readonly size: number;
    readonly cellWidth?: number;
    readonly cellHeight?: number;
    readonly gap: number;
    readonly lineSpacing?: number;
    readonly rowGap?: number;
    readonly groups: readonly AuraContainerGroup[];
    readonly slots?: readonly AuraContainerSlot[];
    /** Schedule each build step separately. A step returns true when it needs another turn. */
    defer?(this: void, frame: Frame, step: (this: void) => true | undefined): (this: void) => void;
    onBuildFailure?(this: void, failure: Failure): void;
    onReusedFrame?(this: void): void;
    /** Observe the accepted filter and candidate filters when either changes during rebind. */
    onGroupChanged?(this: void, frame: Frame, group: AuraGroupFilter): void;
    /** Request the aura reread through the host. A false result uses the unit rebind fallback. */
    reread?(this: void, frame: Frame): boolean;
    /** Observe a successful native activation. */
    onActivated?(this: void, frame: Frame, unit: string): void;
}

export interface AuraFlowLayout {
    readonly gap: number;
    readonly rowGap: number;
    readonly lineWidth: number;
    readonly maxFrameCount: number;
    readonly groupLimits?: Readonly<Partial<Record<string, number>>>;
    readonly groupNewLines?: Readonly<Partial<Record<string, boolean>>>;
}

export interface AuraContainer {
    readonly frame: Frame;
    /** Register a fixed aura slot on this display. */
    addSlot(this: void, slot: AuraContainerSlot): Result<void>;
    /** Force a reread when a new occupant uses the same unit token. */
    activate(this: void, unit: string, force?: boolean): Result<void>;
    /** Update filters and refresh the binding. Exact updates fail closed if the client rejects a filter. */
    rebind(this: void, unit: string, filters: readonly AuraGroupFilter[], exact?: true): Result<void>;
    setGroupEnabled(this: void, key: string, enabled: boolean): Result<void>;
    /** Change native ordering without recreating buttons or reading aura records. */
    setProcessingPolicy(this: void, enabled: boolean): Result<void>;
    setGroupSort(this: void, key: string, sort: AuraGroupSort): Result<void>;
    /** Retune existing native groups out of combat without rebuilding their buttons. */
    setFlowLayout(this: void, layout: AuraFlowLayout): Result<void>;
    /** Change only the native line limit of an already mounted grouped display. */
    setFlowWidth(this: void, width: number): Result<void>;
    moveTo(this: void, destination: Frame, point: AuraContainerOptions["anchor"]): Result<void>;
    setPlacement(this: void, point: AuraContainerOptions["anchor"], grow?: AuraContainerOptions["grow"]): Result<void>;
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

interface NativeGroupLayout {
    elementWidth: number;
    elementHeight: number;
    elementSpacing: number;
    lineSpacing: number;
    groupSpacing: number;
    groupLineSpacing: number;
    forceNewLine?: boolean;
    layoutIndex: number;
}

interface NativeGroupOptions extends NativeSlotOptions {
    maxFrameCount: number;
    sortMethod?: number;
    sortDirection?: number;
    layout: NativeGroupLayout;
}

type NativeContainer = Frame & {
    AddAuraGroup?(this: object, key: string, filter: string, options: NativeGroupOptions): void;
    AddAuraSlot?(this: object, key: string, filter: string, options: NativeSlotOptions): void;
    SetFlowLayoutAxis?(this: object, axis: number): void;
    SetFlowLayoutAnchorPoint(this: object, point: AuraContainerOptions["anchor"]): void;
    SetFlowLayoutGrowthDirection(this: object, primary: number, secondary: number): void;
    SetFlowLayoutMaximumLineSize?(this: object, width: number): void;
    SetAuraProcessingPolicy?(this: object, policy: number, options: object): void;
    SetUnit(this: object, unit: string): void;
    SetEnabled(this: object, enabled: boolean): void;
    UpdateAllAuras?(this: object): void;
    SetAuraGroupFilterString?(this: object, key: string, filter: string): void;
    SetAuraGroupCandidateFilters?(this: object, key: string, candidateFilters?: AuraCandidateFilters): void;
    SetAuraGroupMaxFrameCount?(this: object, key: string, count: number): void;
    SetAuraGroupLayout?(this: object, key: string, layout: NativeGroupLayout): void;
    SetAuraGroupEnabled?(this: object, key: string, enabled: boolean): void;
    SetAuraGroupSortMethod?(this: object, key: string, method: number, direction: number): void;
    SetAuraSlotEnabled?(this: object, key: string, enabled: boolean): void;
};

type Create = (this: void, kind: "AuraContainer", name: undefined, parent: FrameParent,
    template: "CustomAuraContainerTemplate") => NativeContainer | undefined;

declare function rawget(this: void, table: object, key: AuraButton): true | undefined;
declare function rawset(this: void, table: object, key: AuraButton, value: true): void;

const noUnit = "none";

export function createAuraContainer(parent: FrameParent, options: AuraContainerOptions): Result<AuraContainer> {
    const { anchor, defer, gap, groups: suppliedGroups, lineWidth, onActivated, onBuildFailure, onGroupChanged, onReusedFrame, reread, size,
        initialUnit = noUnit, cellWidth = size, cellHeight = size, lineSpacing = gap, rowGap = gap, slots: suppliedSlots = [] } = options;
    const groups = suppliedGroups as OwnedReadonlyArray<AuraContainerGroup>;
    const slots = suppliedSlots as OwnedReadonlyArray<AuraContainerSlot>;
    const hasGroups = groups.length > 0;
    if (!Number.isFinite(size) || size <= 0 || !Number.isFinite(cellWidth) || cellWidth <= 0
        || !Number.isFinite(cellHeight) || cellHeight <= 0 || !Number.isFinite(gap) || gap < 0
        || !Number.isFinite(lineSpacing) || lineSpacing < 0 || !Number.isFinite(rowGap) || rowGap < 0) {
        return fail("Invalid aura layout dimensions");
    }
    if (isSecret(initialUnit) || initialUnit === "") return fail("Invalid initial aura unit token");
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
    if (create === undefined) return fail("Native aura layout is unavailable");
    const sortMethods = rawField<Partial<Record<NonNullable<AuraContainerGroup["sort"]>, number>>>(api, "AuraContainerSortMethod");
    const sortDirections = rawField<{ Normal?: number; Reverse?: number }>(api, "AuraContainerSortDirection");

    const created = protect(() => create("AuraContainer", undefined, parent, "CustomAuraContainerTemplate"));
    if (!created.ok) return created;
    if (created.value === undefined) return fail("The client did not create the aura container");
    const container = created.value;
    const groupSorts = new Map<string, AuraGroupSort>();
    const groupSortDirections = new Map<string, number>();

    const registeredGroups = new Map<string, AuraGroupFilter>();
    const disabledGroups = new Set<string>();
    const groupLimits = new Map<string, number>();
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
    let refreshPending: "activate" | "rebind" | undefined;

    function disable(this: void): Result<void> {
        pendingActivation = undefined;
        refreshPending = undefined;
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
        for (const [key] of registeredGroups) {
            release(() => container.SetAuraGroupMaxFrameCount?.(key, 0));
            release(() => container.SetAuraGroupEnabled?.(key, false));
        }
        for (const key of registeredSlots) release(() => container.SetAuraSlotEnabled?.(key, false));
        release(() => container.SetUnit(noUnit));
        released = result.ok;
        if (released) {
            registeredGroups.clear();
            disabledGroups.clear();
            groupLimits.clear();
        }
        return result;
    }

    function refreshVisibility(this: void) {
        refreshQueued = false;
        const pending = refreshPending;
        refreshPending = undefined;
        if (pending === undefined || !active || retired) return;
        const refreshed = protect(() => {
            if (pending === "rebind" && !container.IsShown()) return;
            container.Hide();
            if (active && !retired) container.Show();
        });
        if (!refreshed.ok) disable();
    }

    function queueVisibilityRefresh(this: void, source: "activate" | "rebind"): void {
        if (!refreshQueued) {
            api.C_Timer.After(0, refreshVisibility);
            refreshQueued = true;
        }
        refreshPending = source;
    }

    function resetUnit(this: void, unit: string): void {
        boundUnit = undefined;
        container.SetUnit(noUnit);
        container.SetUnit(unit);
        boundUnit = unit;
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
                resetUnit(unit);
                queueVisibilityRefresh("activate");
            });
            if (!rebound.ok) {
                disable();
                return rebound;
            }
        } else {
            refreshPending = undefined;
        }

        if (initializationFailure !== undefined) {
            disable();
            return initializationFailure;
        }
        active = true;
        if (onActivated !== undefined) protect(() => onActivated(container, unit));
        return ok(undefined);
    }

    function updateGroup(this: void, requested: AuraGroupFilter): AuraGroupFilter | undefined {
        const { key } = requested;
        const accepted = registeredGroups.get(key);
        const setFilter = container.SetAuraGroupFilterString;
        if (accepted === undefined) return undefined;

        let { filter, candidateFilters } = accepted;
        if (filter !== requested.filter && setFilter !== undefined && protect(() => setFilter.call(container, key, requested.filter)).ok) {
            filter = requested.filter;
        }
        const setCandidates = container.SetAuraGroupCandidateFilters;
        if (setCandidates !== undefined && candidateFilters !== requested.candidateFilters
            && protect(() => setCandidates.call(container, key, requested.candidateFilters)).ok) {
            candidateFilters = requested.candidateFilters;
        }
        if (filter === accepted.filter && candidateFilters === accepted.candidateFilters) return undefined;

        const changed = { key, filter, candidateFilters };
        registeredGroups.set(key, changed);
        return changed;
    }

    function rebind(this: void, unit: string, supplied: readonly AuraGroupFilter[], exact?: true): Result<void> {
        if (retired) return fail("Aura container is retired");
        if (building) return fail("Aura container is still building");
        if (initializationFailure !== undefined) {
            disable();
            return initializationFailure;
        }
        if (isSecret(unit) || unit === "" || unit === noUnit) return fail("Invalid aura unit token");

        const filters = supplied as OwnedReadonlyArray<AuraGroupFilter>;
        const keys = new Set<string>();
        for (const { key, filter } of filters) {
            if (isSecret(key) || isSecret(filter) || filter === "" || !registeredGroups.has(key)) return fail("Invalid aura group filter");
            if (keys.has(key)) return fail("Duplicate aura group filter " + key);
            keys.add(key);
        }

        const changed: AuraGroupFilter[] = [];
        let rejected: string | undefined;
        const rebound = protect(() => {
            container.Hide();
            for (const group of filters) {
                const accepted = updateGroup(group);
                if (accepted !== undefined) changed.push(accepted);
                if (exact) {
                    const current = registeredGroups.get(group.key);
                    if (current?.filter !== group.filter || current?.candidateFilters !== group.candidateFilters) {
                        rejected = group.key;
                        return;
                    }
                }
            }
            resetUnit(unit);
            disabled = false;
            container.SetEnabled(true);
            container.Show();
            queueVisibilityRefresh("rebind");
        });
        const failure = !rebound.ok ? rebound : rejected !== undefined ? fail("The client rejected the aura filter for " + rejected) : initializationFailure;
        if (failure !== undefined) disable();
        else if (!retired) active = true;

        if (onGroupChanged !== undefined) {
            for (const group of changed) {
                if (retired) break;
                if (registeredGroups.get(group.key) === group) protect(() => onGroupChanged(container, group));
            }
        }
        if (failure !== undefined) return failure;
        if (retired) return fail("Aura container is retired");
        if (active && boundUnit === unit && onActivated !== undefined) protect(() => onActivated(container, unit));
        return ok(undefined);
    }

    function setGroupEnabled(this: void, key: string, enabled: boolean): Result<void> {
        const setEnabled = container.SetAuraGroupEnabled;
        const cap = container.SetAuraGroupMaxFrameCount;
        const limit = groupLimits.get(key);
        if (retired || limit === undefined || (setEnabled === undefined && cap === undefined)) return fail("Aura group is unavailable");
        const changed = protect(() => {
            if (setEnabled !== undefined) setEnabled.call(container, key, enabled);
            else cap?.call(container, key, enabled ? limit : 0);
        });
        if (changed.ok) {
            if (enabled) disabledGroups.delete(key);
            else disabledGroups.add(key);
        }
        return changed;
    }

    function sortMethod(sort: AuraGroupSort): number | undefined {
        return sort === "Default" ? sortMethods?.Default ?? sortMethods?.UnitFrameDebuff : sortMethods?.[sort];
    }

    function setGroupSort(this: void, key: string, sort: AuraGroupSort): Result<void> {
        if (retired || building || !registeredGroups.has(key)) return fail("Aura group is unavailable");
        if (groupSorts.get(key) === sort) return ok(undefined);
        if (reveal(api.InCombatLockdown()) !== false) return fail("Aura sorting requires an unlocked client");
        const native = container.SetAuraGroupSortMethod;
        const method = sortMethod(sort);
        const direction = groupSortDirections.get(key) ?? sortDirections?.Normal;
        if (native === undefined || method === undefined || direction === undefined) return fail("Native aura sorting is unavailable");
        const applied = protect(() => native.call(container, key, method, direction));
        if (applied.ok) groupSorts.set(key, sort);
        return applied;
    }

    function nativeGroupLayout(index: number, spacing: number, rows: number, lines: number, forceNewLine?: boolean): NativeGroupLayout {
        return { elementWidth: cellWidth, elementHeight: cellHeight, elementSpacing: spacing,
            lineSpacing: lines, groupSpacing: 0, groupLineSpacing: rows, forceNewLine, layoutIndex: index };
    }

    function setFlowLayout(this: void, layout: AuraFlowLayout): Result<void> {
        if (retired || building || !hasGroups) return fail("Aura groups are unavailable");
        if (reveal(api.InCombatLockdown()) !== false) return fail("Aura flow layout requires an unlocked client");
        const { gap, rowGap, lineWidth, maxFrameCount, groupLimits: limits, groupNewLines } = layout;
        if (!Number.isFinite(gap) || gap < 0 || !Number.isFinite(rowGap) || rowGap < 0
            || !Number.isFinite(lineWidth) || lineWidth <= 0 || !Number.isInteger(maxFrameCount) || maxFrameCount <= 0) {
            return fail("Invalid aura flow layout");
        }
        if (limits !== undefined) {
            for (const key of Object.keys(limits)) {
                const limit = limits[key];
                if (limit !== undefined && (!registeredGroups.has(key) || !Number.isInteger(limit) || limit <= 0)) {
                    return fail("Invalid aura flow limit for " + key);
                }
            }
        }
        const width = container.SetFlowLayoutMaximumLineSize;
        const arrange = container.SetAuraGroupLayout;
        const cap = container.SetAuraGroupMaxFrameCount;
        const nativeEnabled = container.SetAuraGroupEnabled !== undefined;
        if (width === undefined || arrange === undefined || cap === undefined) return fail("Native aura flow updates are unavailable");
        const result = protect(() => {
            width.call(container, lineWidth);
            let index = 0;
            for (const { key, forceNewLine } of groups) {
                const limit = limits?.[key] ?? maxFrameCount;
                arrange.call(container, key, nativeGroupLayout(++index, gap, rowGap, rowGap, groupNewLines?.[key] ?? forceNewLine));
                cap.call(container, key, nativeEnabled || !disabledGroups.has(key) ? limit : 0);
                groupLimits.set(key, limit);
            }
        });
        if (!result.ok) disable();
        return result;
    }

    function setFlowWidth(this: void, width: number): Result<void> {
        if (retired || building || !hasGroups) return fail("Aura groups are unavailable");
        const limit = reveal(width);
        if (limit === undefined || !Number.isFinite(limit) || limit <= 0) return fail("Invalid aura flow width");
        const setWidth = container.SetFlowLayoutMaximumLineSize;
        if (setWidth === undefined) return fail("Native aura flow width is unavailable");
        return protect(() => setWidth.call(container, limit));
    }

    function setPlacement(this: void, point: AuraContainerOptions["anchor"], grow?: AuraContainerOptions["grow"]): Result<void> {
        if (retired) return fail("Aura container is retired");
        const [x, y] = grow ?? [point === "TOPRIGHT" || point === "RIGHT" || point === "BOTTOMRIGHT" ? "Left" : "Right", "Down"];
        const primary = direction?.[x];
        const secondary = direction?.[y];
        if (hasGroups && (primary === undefined || secondary === undefined)) return fail("Native aura growth is unavailable");
        return protect(() => {
            if (hasGroups && primary !== undefined && secondary !== undefined) {
                container.SetFlowLayoutAnchorPoint(point);
                container.SetFlowLayoutGrowthDirection(primary, secondary);
            }
            container.ClearAllPoints();
            container.SetPoint(point, parent, point);
        });
    }

    function moveTo(this: void, destination: Frame, point: AuraContainerOptions["anchor"]): Result<void> {
        if (retired || building) return fail("Aura container is unavailable");
        if (destination === parent) return ok(undefined);
        const idle = disable();
        if (!idle.ok) return idle;
        if (!canWriteRegion(container) || !canWriteRegion(destination)) return fail("Aura parent is locked");
        return protect(() => {
            container.ClearAllPoints();
            container.SetParent(destination);
            container.SetPoint(point, destination, point);
            parent = destination;
        });
    }

    const idle = disable();
    if (!idle.ok) {
        retire();
        return idle;
    }
    // Optional on older clients. Keep the native container and its frame pool across mode switches.
    let processing = false;
    function applyPolicy(enabled: boolean): void {
        if (processing === enabled) return;
        const policies = rawField<{ ProcessAura?: number; None?: number }>(api, "CustomAuraContainerAuraProcessingPolicy");
        if (container.SetAuraProcessingPolicy === undefined || policies?.ProcessAura === undefined || policies.None === undefined) return;
        container.SetAuraProcessingPolicy(enabled ? policies.ProcessAura : policies.None, {});
        processing = enabled;
    }
    function setProcessingPolicy(this: void, enabled: boolean): Result<void> {
        if (retired) return fail("Aura container is retired");
        return protect(() => applyPolicy(enabled));
    }

    const configured = protect(() => {
        const add = hasGroups ? container.AddAuraGroup : undefined;
        if (hasGroups && add === undefined) return undefined;
        applyPolicy(options.processAura === true);
        container.SetUnit(initialUnit);
        if (initialUnit !== noUnit) boundUnit = initialUnit;
        if (hasGroups) {
            // The native aura container needs a rectangle before its first layout pass.
            container.SetSize(1, 1);
            container.SetFlattensRenderLayers?.(true);
            if (axis?.Horizontal !== undefined) container.SetFlowLayoutAxis?.(axis.Horizontal);
            if (lineWidth !== undefined) container.SetFlowLayoutMaximumLineSize?.(lineWidth);
        }
        return { add };
    });
    if (!configured.ok || configured.value === undefined) {
        retire();
        return configured.ok ? fail("Native aura groups are unavailable") : configured;
    }
    const placed = setPlacement(anchor, options.grow);
    if (!placed.ok) {
        retire();
        return placed;
    }
    const add = configured.value.add;

    function registerGroup(group: AuraContainerGroup): Result<void> {
        if (add === undefined) return fail("Native aura groups are unavailable");
        const { candidateFilters, filter, initializeFrame, key, maxFrameCount, sort, sortDirection, templates } = group;
        // Keep the attempted key for retirement even if the native registration fails.
        registeredGroups.set(key, { key, filter, candidateFilters });
        groupLimits.set(key, maxFrameCount);
        const method = sort === undefined ? undefined : sortMethod(sort);
        const direction = sortDirection === undefined ? undefined : sortDirections?.[sortDirection];
        if (sort !== undefined && method !== undefined) groupSorts.set(key, sort);
        if (direction !== undefined) groupSortDirections.set(key, direction);
        let started: number | undefined;
        let initializedCount = 0;
        if (devBuild) {
            if (devViewTiming() !== undefined) started = frameTiming.nowMs();
        }
        const added = protect(() => add.call(container, key, filter, {
            maxFrameCount,
            candidateFilters,
            templateNames: templates,
            sortMethod: method,
            sortDirection: direction,
            initializeFrame: button => {
                if (retired || initializationFailure !== undefined) return;
                if (rawget(initialized, button) === true) {
                    if (onReusedFrame !== undefined) protect(onReusedFrame);
                    return;
                }
                rawset(initialized, button, true);
                if (devBuild) {
                    if (started !== undefined) initializedCount++;
                }
                const result = protect(() => initializeFrame(button));
                if (!result.ok) initializationFailure = result;
            },
            layout: nativeGroupLayout(registeredGroups.size, gap, rowGap, lineSpacing, group.forceNewLine),
        }));
        if (devBuild) {
            if (started !== undefined) {
                const elapsed = frameTiming.nowMs() - started;
                started = undefined;
                devViewTiming()?.("Aura registration / " + key + " / buttons " + String(initializedCount), elapsed);
            }
        }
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

    const auraContainer: AuraContainer = {
        frame: container, addSlot, activate, rebind, setGroupEnabled, setProcessingPolicy, setGroupSort, setFlowLayout, setFlowWidth, setPlacement, moveTo, disable, retire,
    };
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
        const group = groups[registeredGroups.size];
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
