import type { OwnedSet } from "../src/owned-collections";
import { fail, ok, type Failure, type Result } from "../src/result";
import { api } from "./native";
import { protect } from "./protect";
import type { AuraButton, AuraContainerOptions, NativeContainer, AuraContainerSlot } from "./aura-container";

declare function rawget(this: void, table: object, key: AuraButton): true | undefined;
declare function rawset(this: void, table: object, key: AuraButton, value: true): void;

export interface AuraPreparation {
    retired: boolean;
    failure?: Failure;
    readonly initialized: object;
    readonly registeredSlots: OwnedSet<string>;
    readonly uniqueKeys: OwnedSet<string>;
    readonly onReusedFrame?: AuraContainerOptions["onReusedFrame"];
}

export function claimFrame(preparation: AuraPreparation, button: AuraButton): boolean {
    if (rawget(preparation.initialized, button) === true) {
        const reused = preparation.onReusedFrame;
        if (reused !== undefined) protect(reused);
        return false;
    }
    rawset(preparation.initialized, button, true);
    return true;
}

function rollbackSlot(container: NativeContainer, preparation: AuraPreparation, key: string): void {
    const stopped = protect(() => {
        if (container.SetAuraSlotEnabled === undefined) return false;
        container.SetAuraSlotEnabled(key, false);
        return true;
    });
    if (stopped.ok && stopped.value) preparation.registeredSlots.delete(key);
}

export function registerSlot(container: NativeContainer, preparation: AuraPreparation,
    slot: AuraContainerSlot, required: boolean): Result<void> {
    const { candidateFilters, filter, initializeFrame, key, templates } = slot;
    let slotFailure: Failure | undefined;
    let registering = true;
    const added = protect(() => {
        if (container.AddAuraSlot === undefined) return fail("Native aura slots are unavailable");
        // The client can disable a slot, but exposes no way to remove its key.
        preparation.uniqueKeys.add(key);
        preparation.registeredSlots.add(key);
        container.AddAuraSlot(key, filter, {
            candidateFilters,
            templateNames: templates,
            initializeFrame: button => {
                if (preparation.retired || slotFailure !== undefined) return;
                if (!claimFrame(preparation, button)) return;
                const styled = protect(() => initializeFrame(button));
                if (styled.ok) return;
                slotFailure = styled;
                if (registering) return;
                if (required) {
                    preparation.failure ??= styled;
                } else {
                    // Leave the native initializer before changing the slot's enabled state.
                    protect(() => api.C_Timer.After(0, () => {
                        if (!preparation.retired) rollbackSlot(container, preparation, key);
                    }));
                }
            },
        });
        return slotFailure ?? ok(undefined);
    });
    registering = false;
    const result = added.ok ? added.value : added;
    if (!result.ok && preparation.registeredSlots.has(key)) {
        slotFailure = result;
        rollbackSlot(container, preparation, key);
    }
    return result;
}
