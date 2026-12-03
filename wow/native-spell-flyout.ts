import { ownedArray, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { canAccessRegion } from "./frame-access";
import type { Button, Frame, Texture } from "./frames";
import { rawField, setRawField } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { hookScript } from "./native-hooks";
import { installSecure, type SecureFrame, type SecureInstallation } from "./secure-transaction";

interface FlyoutHost {
    SetPopup(this: object, popup: Frame): void;
    TogglePopup(this: object): void;
    HasPopup(this: object): boolean;
    IsPopupOpen(this: object): boolean;
    ClosePopup(this: object): void;
    OnPopupHidden(this: object): void;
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

function ignoreStockArrow(this: void): void {}

/** Connect owned secure action buttons to Blizzard's shared flyout and observe its visible slots for styling. */
export function bindNativeSpellFlyout(this: void, scope: RuntimeScope, options: NativeSpellFlyoutOptions = {}):
    Result<NativeSpellFlyout | undefined> {
    const stockPopup = reveal(rawField<Frame>(api, "SpellFlyout"));
    const methods = reveal(rawField<FlyoutHost>(api, "FlyoutButtonMixin"));
    const mixin = reveal(rawField<(this: void, button: Button, methods: object) => Button>(api, "Mixin"));
    if (!canAccessRegion(stockPopup) || methods === undefined || typeof mixin !== "function"
        || typeof methods.SetPopup !== "function" || typeof methods.TogglePopup !== "function"
        || typeof methods.HasPopup !== "function" || typeof methods.IsPopupOpen !== "function"
        || typeof methods.ClosePopup !== "function" || typeof methods.OnPopupHidden !== "function") return ok(undefined);

    const popup = stockPopup;
    const hostMethods = {
        SetPopup: methods.SetPopup, TogglePopup: methods.TogglePopup, HasPopup: methods.HasPopup,
        IsPopupOpen: methods.IsPopupOpen, ClosePopup: methods.ClosePopup, OnPopupHidden: methods.OnPopupHidden,
        UpdateArrowShown: ignoreStockArrow, OnPopupToggled: ignoreStockArrow, GetPopupDirection: () => options.direction ?? "UP",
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
        const buttons = reveal(rawField<OwnedReadonlyArray<Button>>(popup, "buttons"));
        if (buttons === undefined) return;
        presented = owner;
        const slots = ownedArray<NativeSpellFlyoutSlot>();
        for (const button of buttons) {
            if (!canAccessRegion(button) || reveal(button.IsShown()) !== true) continue;
            const icon = reveal(rawField<Texture>(button, "icon"));
            if (canAccessRegion(icon)) slots.push({ button, icon });
        }
        options.onShow?.(owner, slots);
    }

    const hidden = hookScript(popup, "OnHide", clear, scope);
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
                const previousPopup = rawField(button, "popup");
                if (isSecret(previousPopup)) return fail("Spell flyout popup is unreadable");
                transaction.defer(() => {
                    if (reveal(popup.GetParent()) === button && reveal(popup.IsShown()) === true) return fail("Spell flyout is still open");
                    for (const key of keys) {
                        const current = rawField(button, key);
                        if (!isSecret(current) && current === hostMethods[key]) setRawField(button, key, previous[key]);
                    }
                    const current = rawField(button, "popup");
                    if (!isSecret(current) && current === popup) setRawField(button, "popup", previousPopup);
                });
                const host = mixin(button, hostMethods) as Button & FlyoutHost;
                transaction.defer(() => {
                    if (reveal(popup.GetParent()) === button && reveal(popup.IsShown()) === true) host.ClosePopup();
                });
                host.SetPopup(popup);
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
