import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import type { Result } from "../src/result";
import { ref, shallowRef } from "../src/reactivity";
import { computed, currentScope, watchEffect } from "../src/reactive-scope";
import { isCombatLocked } from "./frame-access";
import { useCombat, onCleanup } from "./hooks";
import { auraScheduler, type AuraPreparationGroup } from "./aura-preparation";
import {
    createAuraContainer,
    type AuraButton,
    type AuraCandidateFilters,
    type AuraContainer,
    type AuraContainerOptions,
    type AuraGroupSort,
} from "./aura-container";
import type { Frame } from "./frames";

export type AuraUnitBinding = string | ((this: void) => string | undefined);
export type AuraInitializationStep = (this: void) => true | void;
export type AuraInitializationScheduler = (
    this: void,
    build: AuraInitializationStep,
    live: (this: void) => boolean,
    optionalWork?: (this: void) => boolean,
) => (() => void) | undefined;

export interface AuraListLayout {
    readonly size: number;
    readonly gap: number;
    readonly perRow: number;
    readonly limit: number;
}
export interface AuraListPlacement {
    readonly origin: AuraContainerOptions["anchor"];
    readonly grow: NonNullable<AuraContainerOptions["grow"]>;
}
export interface AuraListRule {
    readonly enabled: boolean;
    readonly filter: string;
    readonly candidateFilters?: AuraCandidateFilters;
}
export interface AuraListPlan {
    readonly rules: Readonly<Record<string, AuraListRule>>;
    /** Increment only when native filters or processing change. */
    readonly filterRevision: number;
    readonly processAura?: boolean;
    readonly sortRevision?: boolean | number;
    readonly newLines?: Readonly<Partial<Record<string, boolean>>>;
    readonly limits?: Readonly<Partial<Record<string, number>>>;
}
export interface AuraListOptions {
    readonly profile?: never;
    readonly unit: AuraUnitBinding;
    readonly keys: readonly string[];
    readonly baseSize: number;
    /** Return stable arrays. Changes replace the native registration when unlocked. */
    groupKeys?(this: void): readonly string[];
    /** A prepared list can follow a different visual host without rebuilding its native buttons. */
    destination?(this: void): Frame | undefined;
    onPrepared?(this: void): void;
    readonly liveFlowWidth?: boolean;
    /** Share one frame budget for native construction. Omit for synchronous setup. */
    readonly preparation?: AuraPreparationGroup;
    /** Custom scheduling overrides the preparation group for this list. */
    readonly scheduleInitialization?: AuraInitializationScheduler;
    prepareEmptySlot?(this: void): boolean;
    layout(this: void): AuraListLayout;
    placement(this: void): AuraListPlacement;
    plan(this: void): AuraListPlan;
    sort?(this: void, key: string): AuraGroupSort | undefined;
    owner?(this: void): number;
    enabled(this: void): boolean;
    keepEmpty?(this: void): boolean;
    visible?(this: void): boolean;
    initialize(this: void, button: AuraButton, key: string): void;
    onRelease?(this: void): void;
    onReady?(this: void, display?: AuraContainer): void;
    onLayoutApplied?(this: void): void;
}
type ProfileFields = "keys" | "baseSize" | "layout" | "placement" | "plan" | "sort" | "groupKeys" | "preparation";
export type AuraListProfile = Pick<AuraListOptions, ProfileFields> & {
    readonly template?: AuraListOptions["initialize"];
};
type ProfileBinding = Omit<AuraListOptions, ProfileFields | "profile" | "initialize"> & (
    { readonly profile: AuraListProfile; readonly initialize: AuraListOptions["initialize"] } |
    { readonly profile: AuraListProfile & { readonly template: AuraListOptions["initialize"] }; readonly initialize?: undefined }
);

function sharedValue<T>(read: (this: void) => T) {
    const value = computed(read);
    return () => value.value;
}

/** One owner scope per set of equivalent lists. Never capture member state in this profile. */
export function useAuraListProfile<T extends AuraListOptions["initialize"] | undefined = undefined>(this: void, input: Pick<AuraListOptions, ProfileFields> & {
    readonly template?: T;
    available?(this: void, key: string): boolean;
}) {
    const keys = input.keys as OwnedReadonlyArray<string>;
    const available = input.available;
    let registered: OwnedReadonlyArray<string> = ownedArray<string>();
    const groupKeys = available === undefined ? input.groupKeys : sharedValue(() => {
        // Native groups cannot be unregistered. Keep a stable ordered union as settings expand.
        const next = ownedArray<string>();
        for (const key of keys) if (registered.includes(key) || available(key)) next.push(key);
        if (next.length !== registered.length) registered = next;
        return registered;
    });
    return {
        keys: input.keys, baseSize: input.baseSize, sort: input.sort, groupKeys,
        plan: sharedValue(input.plan), layout: sharedValue(input.layout), placement: sharedValue(input.placement),
        preparation: input.preparation, template: input.template as T,
    };
}

type AuraGroupRules = AuraListPlan["rules"];

function auraFlow(layout: AuraListLayout, baseSize: number) {
    const scale = layout.size / baseSize;
    const gap = layout.gap / scale;
    const lineWidth = layout.perRow * baseSize + (layout.perRow - 1) * gap + 0.5 / scale;
    return { gap, rowGap: gap, lineWidth, maxFrameCount: layout.limit };
}

function sameFlow(left: AuraListLayout, right: AuraListLayout): boolean {
    return (
        left.size === right.size && left.gap === right.gap && left.perRow === right.perRow && left.limit === right.limit
    );
}

function samePlacement(left: AuraListPlacement, right: AuraListPlacement): boolean {
    return left.origin === right.origin && left.grow[0] === right.grow[0] && left.grow[1] === right.grow[1];
}

/** The client owns aura changes. Reconfigure only on owner, settings or layout changes. */
export function useAuraList(this: void, options: AuraListOptions | ProfileBinding) {
    const profile = options.profile ?? options as AuraListOptions;
    const initializeButton = options.initialize ?? options.profile.template;
    const scope = currentScope();
    const combat = useCombat();
    const suspended = ref(false);
    const preparation = options.scheduleInitialization === undefined ? profile.preparation : undefined;
    const schedule = preparation === undefined ? options.scheduleInitialization : auraScheduler(preparation);
    const initialized = schedule === undefined ? undefined : ref(0);
    const unitBinding = options.unit;
    // An enabled pool slot can still be waiting for its first unit.
    const live = preparation !== undefined && options.prepareEmptySlot !== undefined && typeof unitBinding !== "string"
        ? () => unitBinding() !== undefined
        : options.enabled;
    let keys = profile.keys as OwnedReadonlyArray<string>;
    const host = shallowRef<Frame | undefined>(undefined);
    let attached: Frame | undefined;
    let optionalWork: (() => boolean) | undefined;
    let display: AuraContainer | undefined;
    let building: AuraContainer | undefined;
    let pendingStep: AuraInitializationStep | undefined;
    let appliedLayout: AuraListLayout | undefined;
    let rejectedWidth: number | undefined;
    let appliedPlacement: AuraListPlacement | undefined;
    let appliedLimits: AuraListPlan["limits"];
    let appliedPlan: AuraListPlan | undefined;
    let appliedSort: AuraListPlan["sortRevision"];
    let appliedNewLines: AuraListPlan["newLines"];
    let active = false;
    let appliedAnyEnabled = false;
    let lastUnit: string | undefined;
    let lastOwner = -1;
    let failed = false;
    let retryBinding = false;
    let cancelInitialization: (() => void) | undefined;
    let filters: ReturnType<typeof createFilters> | undefined;

    function createFilters() {
        return ownedArray<{ key: string; filter: string; candidateFilters?: AuraCandidateFilters }>();
    }
    function bindingFilters(rules: AuraGroupRules) {
        // The adapter consumes the list synchronously. Each lane keeps its own scratch entries.
        filters ??= createFilters();
        const entries = filters;
        let index = 0;
        for (const key of keys) {
            const rule = rules[key];
            const entry = entries[index];
            index += 1;
            if (entry === undefined)
                entries.push({ key, filter: rule.filter, candidateFilters: rule.candidateFilters });
            else {
                entry.filter = rule.filter;
                entry.candidateFilters = rule.candidateFilters;
            }
        }
        return entries;
    }

    function hasEnabledGroup(rules: AuraGroupRules) {
        for (const key of keys) if (rules[key].enabled) return true;
        return false;
    }

    function cancelBuild() {
        cancelInitialization?.();
        cancelInitialization = undefined;
    }

    function release(this: void): void {
        cancelBuild();
        options.onReady?.();
        options.onRelease?.();
        scope?.report(building?.retire());
        building = undefined;
        pendingStep = undefined;
        scope?.report(display?.retire());
        display = undefined;
        attached = undefined;
        optionalWork = undefined;
        filters = undefined;
        lastUnit = undefined;
        appliedLayout = undefined;
        rejectedWidth = undefined;
        appliedPlacement = undefined;
        appliedLimits = undefined;
        appliedPlan = undefined;
        appliedSort = undefined;
        appliedNewLines = undefined;
        active = false;
        retryBinding = false;
        suspended.value = false;
    }

    function check(result: Result<unknown>): boolean {
        if (result.ok) return true;
        release();
        failed = true;
        suspended.value = true;
        scope?.report(result);
        return false;
    }

    function initialize(parent: Frame, plan: AuraListPlan, layout: AuraListLayout, place: AuraListPlacement) {
        const { rules, limits, newLines, sortRevision } = plan;
        const { gap, rowGap, lineWidth, maxFrameCount } = auraFlow(layout, profile.baseSize);
        let prepared: AuraContainer | undefined;

        function finish(container: AuraContainer) {
            building = undefined;
            display = container;
            attached = parent;
            appliedAnyEnabled = false;
            for (const key of keys) {
                if (rules[key].enabled) appliedAnyEnabled = true;
                else if (!check(container.setGroupEnabled(key, false))) return;
            }
            appliedLayout = layout;
            appliedPlacement = place;
            appliedPlan = plan;
            appliedLimits = limits;
            appliedSort = sortRevision;
            appliedNewLines = newLines;
            options.onLayoutApplied?.();
            options.onPrepared?.();
        }

        const created = createAuraContainer(parent, {
            processAura: plan.processAura,
            defer:
                schedule === undefined
                    ? undefined
                    : (_, step) => {
                          let registered = 0;
                          optionalWork = () => registered > 0 && registered < keys.length;
                          pendingStep = () => {
                              if (step() === true) {
                                  registered++;
                                  return true;
                              }
                              if (prepared === undefined || building !== prepared) return;
                              cancelInitialization = undefined;
                              pendingStep = undefined;
                              finish(prepared);
                              if (initialized !== undefined) initialized.value++;
                          };
                          cancelInitialization = schedule(pendingStep, live, optionalWork);
                          return cancelBuild;
                      },
            onBuildFailure: (failure) => {
                if (prepared !== undefined && building === prepared) check(failure);
            },
            anchor: place.origin,
            grow: place.grow,
            size: profile.baseSize,
            gap,
            rowGap,
            lineWidth,
            groups: keys.map((key) => {
                return {
                    key,
                    maxFrameCount: limits?.[key] ?? maxFrameCount,
                    filter: rules[key].filter,
                    candidateFilters: rules[key].candidateFilters,
                    forceNewLine: newLines?.[key],
                    sort: profile.sort?.(key),
                    initializeFrame: (button) => initializeButton(button, key),
                };
            }),
        });
        if (!created.ok) {
            check(created);
            return;
        }
        if (schedule === undefined) finish(created.value);
        else if (cancelInitialization !== undefined) {
            prepared = created.value;
            building = prepared;
        } else {
            pendingStep = undefined;
            scope?.report(created.value.retire());
        }
    }

    function retryAfterCombat(result: Result<unknown>): boolean {
        if (result.ok) return true;
        if (!combat.value) return check(result);
        suspended.value = true;
        scope?.report(display?.disable());
        active = false;
        retryBinding = true;
        options.onReady?.();
        return false;
    }

    function updateLayout(
        container: AuraContainer,
        layout: AuraListLayout,
        place: AuraListPlacement,
        plan: AuraListPlan,
    ): boolean {
        const breaks = plan.newLines;
        const sort = plan.sortRevision;
        const flowChanged =
            appliedLayout !== undefined &&
            (!sameFlow(appliedLayout, layout) || appliedLimits !== plan.limits || appliedNewLines !== breaks);
        const moved = appliedPlacement !== undefined && !samePlacement(appliedPlacement, place);
        // Only a deferred native write needs to wake up at the end of combat.
        if (!flowChanged && !moved && appliedSort === sort) {
            options.onLayoutApplied?.();
            return true;
        }
        if (combat.value) {
            if (options.liveFlowWidth === true && updateLiveWidth(container, layout, place))
                options.onLayoutApplied?.();
            return true;
        }
        rejectedWidth = undefined;
        if (flowChanged) {
            const flow = auraFlow(layout, profile.baseSize);
            if (!check(container.setFlowLayout({ ...flow, groupLimits: plan.limits, groupNewLines: breaks })))
                return false;
        }
        if (moved && !check(container.setPlacement(place.origin, place.grow))) return false;
        if (profile.sort !== undefined && appliedSort !== sort) {
            for (const key of keys) {
                const next = profile.sort(key);
                if (next !== undefined && !check(container.setGroupSort(key, next))) return false;
            }
        }
        appliedLayout = layout;
        appliedPlacement = place;
        appliedLimits = plan.limits;
        appliedNewLines = breaks;
        appliedSort = sort;
        options.onLayoutApplied?.();
        return true;
    }

    function updateLiveWidth(container: AuraContainer, layout: AuraListLayout, place: AuraListPlacement): boolean {
        const previous = appliedLayout;
        if (
            previous === undefined ||
            appliedPlacement === undefined ||
            !samePlacement(appliedPlacement, place) ||
            previous.size !== layout.size ||
            previous.gap !== layout.gap ||
            previous.limit !== layout.limit
        )
            return false;
        if (previous.perRow === layout.perRow) {
            rejectedWidth = undefined;
            return true;
        }
        const width = auraFlow(layout, profile.baseSize).lineWidth;
        if (rejectedWidth === width) return false;
        const result = container.setFlowWidth(width);
        rejectedWidth = result.ok ? undefined : width;
        if (result.ok) appliedLayout = layout;
        return result.ok;
    }

    function sync(this: void, allowInitialization = false): void {
        void initialized?.value;
        const parent = host.value;
        if (parent === undefined || failed) return;
        const requested = profile.groupKeys?.() as OwnedReadonlyArray<string> | undefined;
        if (requested !== undefined && requested !== keys &&
            ((display === undefined && building === undefined) || !(isCombatLocked() && combat.value))) {
            if (display !== undefined || building !== undefined) release();
            keys = requested;
        }
        if (keys.length === 0) {
            cancelBuild();
            return;
        }
        const enabled = options.enabled();
        const unit = typeof unitBinding === "string" ? unitBinding : unitBinding();
        const canPrepare = unit === undefined ? options.prepareEmptySlot?.() === true : enabled;
        if (building !== undefined) {
            if (!canPrepare) cancelBuild();
            else if (pendingStep !== undefined)
                cancelInitialization ??= schedule?.(pendingStep, live, optionalWork);
            return;
        }
        if (display === undefined) {
            if (!canPrepare) {
                cancelBuild();
                return;
            }
            // A preparation group retains the request through combat. Leave the first
            // plan and layout reads to its budgeted step, using the latest unit.
            if (preparation === undefined && isCombatLocked() && combat.value) return;
            if (!allowInitialization && schedule !== undefined) {
                cancelInitialization ??= schedule(() => {
                    cancelInitialization = undefined;
                    sync(true);
                }, live);
                return;
            }
        }
        const shown = enabled && options.visible?.() !== false && unit !== undefined;
        const keepEmpty = options.keepEmpty?.() === true;
        if (display !== undefined && !shown && !keepEmpty) {
            if (active) {
                const disabled = display.disable();
                if (!disabled.ok && !retryAfterCombat(disabled)) return;
            }
            active = false;
            options.onReady?.(undefined);
            return;
        }
        const plan = profile.plan();
        const owner = options.owner?.() ?? 0;
        const layout = profile.layout();
        const place = profile.placement();
        if (display === undefined) initialize(parent, plan, layout, place);
        const container = display;
        if (container === undefined || appliedPlan === undefined) return;
        if (shown && options.destination !== undefined) {
            const destination = options.destination();
            if (destination === undefined) {
                if (active && !retryAfterCombat(container.disable())) return;
                active = false;
                options.onReady?.();
                return;
            }
            if (destination !== attached) {
                active = false;
                if (!retryAfterCombat(container.moveTo(destination, place.origin))) return;
                attached = destination;
            }
        }
        const previous = appliedPlan.rules;
        const rebind = retryBinding || appliedPlan.filterRevision !== plan.filterRevision;
        if (
            rebind &&
            plan.processAura !== undefined &&
            !retryAfterCombat(container.setProcessingPolicy(plan.processAura))
        )
            return;
        const rules = plan.rules;
        if ((shown || keepEmpty) && !updateLayout(container, layout, place, plan)) return;
        const anyEnabled = rules === previous ? appliedAnyEnabled : hasEnabledGroup(rules);
        if (!shown || unit === undefined || (!keepEmpty && !anyEnabled)) {
            if (active && !retryAfterCombat(container.disable())) return;
            active = false;
            options.onReady?.(keepEmpty && enabled ? container : undefined);
            return;
        }
        // Disable old groups before enabling their replacements. Unchanged rules need neither pass.
        if (rules !== previous || retryBinding) {
            for (let pass = 0; pass < 2; pass++) {
                const enable = pass === 1;
                for (const key of keys) {
                    if (
                        rules[key].enabled === enable &&
                        (retryBinding || enable !== previous[key].enabled) &&
                        !retryAfterCombat(container.setGroupEnabled(key, enable))
                    )
                        return;
                }
            }
        }

        if (rebind || !active || unit !== lastUnit || owner !== lastOwner) {
            const result = rebind
                ? container.rebind(unit, bindingFilters(rules), true)
                : container.activate(unit, lastOwner !== owner);
            if (!retryAfterCombat(result)) return;
            active = true;
            lastUnit = unit;
            lastOwner = owner;
        }
        appliedPlan = plan;
        appliedAnyEnabled = anyEnabled;
        retryBinding = false;
        suspended.value = false;
        options.onReady?.(container);
    }

    function bind(this: void, frame?: Frame) {
        if (frame === host.value) return;
        release();
        failed = false;
        host.value = frame;
        sync();
    }

    watchEffect(sync, "Aura list");
    onCleanup(() => bind(undefined));
    return { suspended, bind };
}
