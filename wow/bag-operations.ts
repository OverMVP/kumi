import { fail, ok, type Result } from "../src/result";
import { isBagCursorEmpty, readBagContainer, readCharacterBankBagIds, readEquippedBagIds } from "./bag-containers";
import { isCombatLocked } from "./frame-access";
import { api, reveal } from "./native";
import { protect } from "./protect";

type BagSortTarget = "bags" | "bank";

/** Whether the current banker allows changing the character bank, in addition to viewing it. */
export function canUseCharacterBank(this: void): boolean {
    return reveal(api.C_Bank?.CanUseBank?.(api.Enum.BankType.Character)) === true;
}

/**
 * Ask the client to organize its bags. Blizzard chooses destinations and
 * respects specialty bags. The caller observes bag update events for settlement.
 */
export function requestPhysicalBagSort(this: void, target: BagSortTarget): Result<void> {
    if (isCombatLocked() || !isBagCursorEmpty()) return fail("Finish combat and put down the cursor item before sorting.");
    if (target === "bank" && !canUseCharacterBank()) return fail("Your personal bank is unavailable.");
    const bank = target === "bank" ? readCharacterBankBagIds() : undefined;
    if (bank !== undefined && !bank.ok) return bank;
    const ids = target === "bank" ? bank?.value : readEquippedBagIds();
    if (ids === undefined || ids.length === 0) return fail("There are no accessible bags to sort.");
    for (const id of ids) {
        const container = readBagContainer(id);
        if (!container.ok) return container;
        if (container.value === undefined) return fail("A container is unavailable.");
        for (const slot of container.value.slots) {
            if (slot.kind === "unavailable" || slot.kind === "item" && slot.locked !== false) {
                return fail("Wait for the current inventory changes to finish.");
            }
        }
    }

    const result = protect(() => {
        if (target === "bank") {
            const sort = reveal(api.C_Container.SortBank);
            if (typeof sort !== "function") return fail("This client does not support bank sorting.");
            sort(api.Enum.BankType.Character);
        } else {
            const sort = reveal(api.C_Container.SortBags);
            if (typeof sort !== "function") return fail("This client does not support bag sorting.");
            sort();
        }
        return ok(undefined);
    });
    return result.ok ? result.value : result;
}
