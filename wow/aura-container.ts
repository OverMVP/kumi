import { fail, ok, type Failure, type Result } from "../src/result";
import type { FontString, Frame, FrameMap, FrameParent, Texture } from "./frames";
import { rawField, weakKeys } from "./lua-table";
import { api, isSecret } from "./native";
import { protect } from "./protect";

export type AuraButton = Frame & {
    SetIcon?(this: object, texture: Texture): void;
    SetDurationCooldown?(this: object, cooldown: FrameMap["Cooldown"]): void;
    SetApplicationCount?(this: object, text: FontString): void;
    SetTooltipAnchorPoint?(this: object, anchor: "ANCHOR_BOTTOMRIGHT", x: number, y: number): void;
};

export interface AuraContainerGroup {
    readonly key: string;
    readonly filter: string;
    readonly maxFrameCount: number;
    readonly initializeFrame: (this: void, button: AuraButton) => void;
}

export interface AuraContainerOptions {
    readonly anchor: "TOPLEFT" | "TOPRIGHT";
    readonly size: number;
    readonly gap: number;
    readonly groups: readonly AuraContainerGroup[];
}

export interface AuraContainer {
    /** Force a reread when a new occupant uses the same unit token. */
    activate(this: void, unit: string, force?: boolean): Result<void>;
    /** Hide the display and keep its native groups for reuse. */
    disable(this: void): Result<void>;
    /** Release the native groups and prevent further activation. */
    retire(this: void): Result<void>;
}

interface FlowDirection {
    Left?: number;
    Right?: number;
    Down?: number;
}

interface FlowLayoutAxis {
    Horizontal?: number;
}

interface NativeGroupOptions {
    maxFrameCount: number;
    initializeFrame(this: void, button: AuraButton): void;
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
    SetFlowLayoutAxis?(this: object, axis: number): void;
    SetFlowLayoutAnchorPoint(this: object, point: AuraContainerOptions["anchor"]): void;
    SetFlowLayoutGrowthDirection(this: object, primary: number, secondary: number): void;
    SetUnit(this: object, unit: string): void;
    SetEnabled(this: object, enabled: boolean): void;
    UpdateAllAuras?(this: object): void;
    SetAuraGroupMaxFrameCount?(this: object, key: string, count: number): void;
    SetAuraGroupEnabled?(this: object, key: string, enabled: boolean): void;
};

type Create = (this: void, kind: "AuraContainer", name: undefined, parent: FrameParent,
    template: "CustomAuraContainerTemplate") => NativeContainer | undefined;

declare function rawget(this: void, table: object, key: AuraButton): true | undefined;
declare function rawset(this: void, table: object, key: AuraButton, value: true): void;

const noUnit = "none";

export function createAuraContainer(parent: FrameParent, options: AuraContainerOptions): Result<AuraContainer> {
    const { anchor, gap, groups, size } = options;
    if (!Number.isFinite(size) || size <= 0 || !Number.isFinite(gap) || gap < 0) return fail("Invalid aura layout dimensions");
    if (groups.length === 0) return fail("An aura container needs at least one group");
    const uniqueKeys = new Set<string>();
    for (const { key, filter, maxFrameCount } of groups) {
        if (key === "" || filter === "" || !Number.isInteger(maxFrameCount) || maxFrameCount <= 0) {
            return fail("Invalid aura group");
        }
        if (uniqueKeys.has(key)) return fail("Duplicate aura group " + key);
        uniqueKeys.add(key);
    }

    const create = rawField<Create>(api, "CreateFrame");
    const anchorUtil = rawField<{ FlowDirection?: FlowDirection; FlowLayoutAxis?: FlowLayoutAxis }>(api, "AnchorUtil");
    const direction = anchorUtil?.FlowDirection ?? rawField<FlowDirection>(api, "FlowDirection");
    const axis = anchorUtil?.FlowLayoutAxis ?? rawField<FlowLayoutAxis>(api, "FlowLayoutAxis");
    const horizontal = anchor === "TOPLEFT" ? direction?.Right : direction?.Left;
    const down = direction?.Down;
    if (create === undefined || horizontal === undefined || down === undefined) return fail("Native aura layout is unavailable");

    const created = protect(() => create("AuraContainer", undefined, parent, "CustomAuraContainerTemplate"));
    if (!created.ok) return created;
    const frame = created.value;
    if (frame === undefined) return fail("The client did not create the aura container");
    const container = frame;

    const registered: string[] = [];
    const initialized = weakKeys({});
    let initializationFailure: Failure | undefined;
    let boundUnit: string | undefined;
    let active = false;
    let disabled = false;
    let retired = false;
    let released = false;
    let refreshQueued = false;
    let refreshPending = false;

    function disable(this: void): Result<void> {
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
        let result = disable();
        function release(run: (this: void) => void) {
            const attempt = protect(run);
            if (result.ok) result = attempt;
        }
        for (const key of registered) {
            release(() => container.SetAuraGroupMaxFrameCount?.(key, 0));
            release(() => container.SetAuraGroupEnabled?.(key, false));
        }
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
        return ok(undefined);
    }

    const idle = disable();
    if (!idle.ok) {
        retire();
        return idle;
    }
    const configured = protect(() => {
        const add = container.AddAuraGroup;
        if (add === undefined) return false;
        container.SetUnit(noUnit);
        container.SetFlattensRenderLayers?.(true);
        if (axis?.Horizontal !== undefined) container.SetFlowLayoutAxis?.(axis.Horizontal);
        container.SetFlowLayoutAnchorPoint(anchor);
        container.SetFlowLayoutGrowthDirection(horizontal, down);
        container.SetPoint(anchor, parent, anchor);

        for (const { key, filter, maxFrameCount, initializeFrame } of groups) {
            registered.push(key);
            add.call(container, key, filter, {
                maxFrameCount,
                initializeFrame: button => {
                    if (retired || initializationFailure !== undefined || rawget(initialized, button) === true) return;
                    rawset(initialized, button, true);
                    const result = protect(() => initializeFrame(button));
                    if (!result.ok) initializationFailure = result;
                },
                layout: {
                    elementWidth: size,
                    elementHeight: size,
                    elementSpacing: gap,
                    elementSpacingX: gap,
                    elementSpacingY: gap,
                    lineSpacing: gap,
                    layoutIndex: registered.length,
                },
            });
            if (initializationFailure !== undefined) break;
        }
        return true;
    });
    if (!configured.ok || !configured.value || initializationFailure !== undefined) {
        retire();
        if (!configured.ok) return configured;
        return initializationFailure ?? fail("Native aura groups are unavailable");
    }
    return ok({ activate, disable, retire });
}
