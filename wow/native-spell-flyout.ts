import { ownedArray, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { canAccessRegion } from "./frame-access";
import type { Button, Frame, Texture } from "./frames";
import { rawField, setRawField } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { createProtectedLayoutUpdate, type ProtectedLayoutUpdate } from "./protected-layout";
import { hookScript } from "./native-hooks";
import { installSecure, type SecureFrame, type SecureInstallation } from "./secure-transaction";

interface StockFlyout extends Frame {
    AttachToButton(this: object, button: Button): void;
    DetatchFromButton(this: object): void;
    IsAttachedToButton(this: object, button: Button): boolean;
}

export interface NativeSpellFlyoutSlot {
    readonly button: Button;
    readonly icon: Texture;
}

export interface NativeSpellFlyoutOptions {
    readonly direction?: "UP" | "DOWN" | "LEFT" | "RIGHT";
    readonly offset?: number;
    readonly crossAxisSize?: number;
    onShow?(this: void, owner: Button, slots: readonly NativeSpellFlyoutSlot[]): void;
    onHide?(this: void, owner: Button): void;
}

export interface NativeSpellFlyout {
    attach(this: void, button: Button): Result<void>;
    detach(this: void, button: Button): Result<void>;
}

/** Connect owned secure action buttons to Blizzard?s shared flyout and observe its visible slots for styling. */
export function bindNativeSpellFlyout(this: void, scope: RuntimeScope, options: NativeSpellFlyoutOptions = {}):
    Result<NativeSpellFlyout | undefined> {
    const stockPopup = reveal(rawField<StockFlyout>(api, "SpellFlyout"));
    if (!canAccessRegion(stockPopup) || stockPopup === undefined
        || typeof stockPopup.AttachToButton !== "function" || typeof stockPopup.DetatchFromButton !== "function"
        || typeof stockPopup.IsAttachedToButton !== "function") return ok(undefined);

    const popup: StockFlyout = stockPopup;
    let closing = false;
    let attached: Button | undefined;
    let deferredClose: ProtectedLayoutUpdate | undefined;
    let pendingOwner: Button | undefined;
    function isOpen(this: Button) {
        return reveal(popup.IsAttachedToButton(this)) === true;
    }
    function close(this: Button) {
        if (closing || !isOpen.call(this)) return;
        if (reveal(api.InCombatLockdown()) !== false) {
            if (!scope.isActive()) return;
            if (deferredClose === undefined) {
                const ready = createProtectedLayoutUpdate(() => {
                    const owner = pendingOwner;
                    pendingOwner = undefined;
                    if (owner !== undefined && owner === attached) close.call(owner);
                }, { scope, label: "Close native spell flyout" });
                if (!ready.ok) {
                    scope.nextTick(() => ready);
                    return;
                }
                deferredClose = ready.value;
            }
            pendingOwner = this;
            const queued = deferredClose.request();
            if (!queued.ok) scope.nextTick(() => queued);
            return;
        }
        closing = true;
        try {
            popup.DetatchFromButton();
            if (attached === this) attached = undefined;
            if (pendingOwner === this) pendingOwner = undefined;
        } finally {
            closing = false;
        }
    }
    function toggle(this: Button) {
        if (reveal(api.InCombatLockdown()) !== false) return;
        if (attached !== undefined && reveal(popup.IsShown()) === false) close.call(attached);
        if (isOpen.call(this)) close.call(this);
        else {
            popup.AttachToButton(this);
            attached = this;
        }
    }
    // SecureTemplates resolves self.popup for every action, including ordinary spells.
    // Keep that field untouched so those clicks use the client-owned global SpellFlyout.
    const hostMethods = {
        TogglePopup: toggle, HasPopup: () => true, IsPopupOpen: isOpen, ClosePopup: close,
        GetPopupDirection: () => options.direction ?? "UP",
        popupOffset: options.offset ?? -3, popupCrossAxisSize: options.crossAxisSize ?? 38,
    };
    const keys = Object.keys(hostMethods) as OwnedArray<keyof typeof hostMethods>;
    const owners = new Map<Button, SecureInstallation>();
    let presented: Button | undefined;

    function clear(this: void) {
        const owner = presented;
        presented = undefined;
        if (owner !== undefined) options.onHide?.(owner);
    }

    function show(this: void) {
        clear();
        const owner = reveal(popup.GetParent()) as Button | undefined;
        if (owner === undefined || !owners.has(owner)) return;
        presented = owner;
        const buttons = reveal(rawField<OwnedReadonlyArray<Button>>(popup, "buttons"));
        if (buttons === undefined) return;
        const slots = ownedArray<NativeSpellFlyoutSlot>();
        for (const button of buttons) {
            if (!canAccessRegion(button) || reveal(button.IsShown()) !== true) continue;
            const icon = reveal(rawField<Texture>(button, "icon"));
            if (canAccessRegion(icon)) slots.push({ button, icon });
        }
        options.onShow?.(owner, slots);
    }

    const hidden = hookScript(popup, "OnHide", () => {
        if (attached !== undefined) close.call(attached);
        clear();
    }, scope);
    if (!hidden.ok) return hidden;
    const shown = hookScript(popup, "OnShow", show, scope);
    if (!shown.ok) { hidden.value(); return shown; }
    const cleanup = scope.onDispose(() => { clear(); owners.clear(); });
    if (!cleanup.ok) { shown.value(); hidden.value(); return cleanup; }

    return ok({
        attach(button) {
            if (owners.has(button)) return ok(undefined);
            const installed = installSecure(button as Button & SecureFrame, "native-spell-flyout", { scope }, [popup, hostMethods], (transaction, dispose) => {
                if (!canAccessRegion(button)) return fail("Spell flyout owner is inaccessible");
                const previous = {} as OwnedRecord<Partial<Record<keyof typeof hostMethods, unknown>>>;
                for (const key of keys) {
                    const value = rawField(button, key);
                    if (isSecret(value)) return fail("Spell flyout owner data is unreadable");
                    previous[key] = value;
                }

                transaction.defer(() => {
                    if (isOpen.call(button)) return fail("Spell flyout is still attached");
                    for (const key of keys) {
                        const current = rawField(button, key);
                        if (!isSecret(current) && current === hostMethods[key]) setRawField(button, key, previous[key]);
                    }
                });
                const target = button as Button & SecureFrame;
                const captured = transaction.capture(target, "kumi-stock-flyout");
                if (!captured.ok) return captured;
                target.SetAttribute("kumi-stock-flyout", "outside-combat");
                for (const key of keys) setRawField(button, key, hostMethods[key]);
                transaction.defer(() => close.call(button));
                return ok({ dispose });
            });
            if (!installed.ok) return installed;
            owners.set(button, installed.value);
            return ok(undefined);
        },
        detach(button) {
            const owner = owners.get(button);
            if (owner === undefined) return ok(undefined);
            if (presented === button) clear();
            const released = owner.dispose();
            if (released.ok) owners.delete(button);
            return released;
        },
    });
}
