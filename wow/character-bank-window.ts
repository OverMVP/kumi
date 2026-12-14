import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { BagWindowLease } from "./bag-window";
import { canAccessRegion, isCombatLocked, readFrameShown } from "./frame-access";
import { createFrame, type Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { hookSecureFunction } from "./native-hooks";
import { protect } from "./protect";
import { finishProtectedRestore } from "./protected-layout";

/** Whether the current banker makes the player's own bank accessible. */
export function canViewCharacterBank(this: void): boolean {
    return reveal(api.C_Bank?.CanViewBank?.(api.Enum.BankType.Character)) === true;
}

/** Finish the active character-bank interaction with the game's own close command. */
export function closeCharacterBank(this: void): Result<void> {
    if (!canViewCharacterBank()) return ok(undefined);
    return protect(() => api.C_Bank.CloseBankFrame());
}

/**
 * Park the stock bank while closed. Moving a displayed BankFrame out of view
 * runs its OnHide and ends the player's banking session.
 */
export function attachStockCharacterBank(this: void, scope: RuntimeScope,
    closeRequested: (this: void) => void): Result<BagWindowLease | undefined> {
    if (isCombatLocked()) return ok(undefined);
    const stock = reveal(rawField<Frame>(api, "BankFrame"));
    const screen = api.UIParent as Frame;
    if (!canAccessRegion(stock) || reveal(stock.GetParent()) !== screen) return fail("The stock bank window is unavailable");
    if (readFrameShown(stock) !== false) return ok(undefined);
    const frame: Frame = stock;
    const parking = createFrame("Frame", undefined, screen);
    parking.SetAllPoints(screen);
    parking.Hide();
    let active = true;
    let unbind: (() => void) | undefined;
    let queued = false;
    const observe = hookSecureFunction("HideUIPanel", (panel) => {
        if (!active || queued || reveal(panel) !== frame) return;
        queued = true;
        scope.nextTick(() => {
            queued = false;
            if (active && readFrameShown(frame) === false) closeRequested();
        }, "Next tick / bank window");
    }, scope);
    if (!observe.ok) return observe;
    const stop = observe.value;

    function restore(this: void): Result<boolean> {
        if (isCombatLocked()) return ok(false);
        const result = protect(() => {
            if (reveal(frame.GetParent()) === parking) frame.SetParent(screen);
        });
        if (!result.ok) return result;
        active = false;
        unbind?.();
        unbind = undefined;
        stop();
        return ok(true);
    }

    const parked = protect(() => frame.SetParent(parking));
    if (!parked.ok) {
        restore();
        return parked;
    }
    const lifetime = scope.onDispose(() => finishProtectedRestore(restore));
    if (!lifetime.ok) {
        finishProtectedRestore(restore);
        return lifetime;
    }
    unbind = lifetime.value;
    return ok({ restore });
}
