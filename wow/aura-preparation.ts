import { createPreparationQueue, type PreparationOptions } from "../src/preparation-queue";
import { currentScope } from "../src/reactive-scope";
import { useCombat, useEvent } from "./hooks";

declare const preparationBrand: unique symbol;

/** A shared frame budget for related lists. The defining scope owns the work. */
export interface AuraPreparationGroup {
    readonly [preparationBrand]: true;
    /** Number of lists waiting for a native registration step, for diagnostics. */
    pending(this: void): number;
}

/** Limit the number of lists advanced in a pass or allow spare startup work. */
export interface AuraPreparationOptions extends Pick<PreparationOptions, "label" | "limit" | "warmup" | "prioritizeLive"> {
    /** A reactive gate for the entire group, independent of individual unit visibility. */
    enabled?(this: void): boolean;
}

type PreparationState = AuraPreparationGroup & Pick<ReturnType<typeof createPreparationQueue>, "schedule">;

/**
 * Create once in a store or parent setup. Pass the same preparation to every related
 * aura profile or list. Live groups take precedence over spare slots by default.
 */
export function useAuraPreparation(this: void, options: AuraPreparationOptions = {}): AuraPreparationGroup {
    const combat = useCombat();
    const scope = currentScope();
    const enabled = options.enabled;
    const queue = createPreparationQueue(scope, {
        lane: "normal",
        label: options.label ?? "Prepare aura lists",
        limit: Math.max(1, Math.floor(options.limit ?? 1)),
        prioritizeLive: options.prioritizeLive ?? true,
        warmup: options.warmup,
        blocked: () => combat.value || enabled?.() === false,
    });
    // Queue before the next frame's cutoff. Waiting for the reactive flush would
    // miss that frame. useCombat registered its shared state listener first.
    useEvent("PLAYER_REGEN_ENABLED", queue.resume);
    if (enabled !== undefined) {
        // A row can attach during a pause that ends within the same reactive flush.
        scope?.report(scope.watch(enabled, ready => {
            if (ready) queue.resume();
        }, { equals: false }));
    }
    return { schedule: queue.schedule, pending: queue.pending } as PreparationState;
}

/** @internal Only the list may enqueue or cancel one of its native build steps. */
export function auraScheduler(this: void, preparation: AuraPreparationGroup) {
    return (preparation as PreparationState).schedule;
}
