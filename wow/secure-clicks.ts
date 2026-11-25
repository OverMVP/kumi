import type { OwnedArray, OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { luaString } from "./lua-string";
import { api, isSecret, reveal } from "./native";
import { hasCreatedSecureStateHandler, registerSecureStateDriver } from "./secure-state";
import {
    attributeName, installSecure, luaLiteral, missingInput, namedButton, positiveInteger, readableArray, secureFrame, secureUpdate, SecureTransaction,
    type SecureButton, type SecureFrame, type SecureInstallation, type SecureOptions,
} from "./secure-transaction";

export interface SecureKeyPressSettings {
    keyDown: boolean;
    attribute?: string;
    /** Existing registration to restore when the builder releases the button. */
    clicks?: readonly string[];
}

export interface SecureKeyPressOptions extends SecureOptions, SecureKeyPressSettings {}

export interface SecureKeyPressInstallation extends SecureInstallation {
    update(this: void, keyDown: boolean): Result<void>;
}

export interface SecureToggleOptions extends SecureOptions {
    catcher?: SecureButton;
    escapeCloses?: boolean;
}

export interface SecureClickPassthroughOptions extends SecureOptions {
    closeAfter?: SecureFrame;
}

export type SecureFlyoutSide = "left" | "up";
export type SecureFlyoutAction = { readonly kind: "spell" | "action"; readonly id: number };

export interface SecureFlyoutAttributes {
    count?: string;
    spellPrefix?: string;
    actionPrefix?: string;
    side?: string;
}

export interface SecureFlyoutOptions extends SecureOptions {
    popup: SecureFrame;
    catcher: SecureButton;
    slots: readonly SecureButton[];
    actions?: readonly SecureFlyoutAction[];
    closeOnCombat?: boolean;
    side?: SecureFlyoutSide;
    attributes?: SecureFlyoutAttributes;
    keyPress?: SecureKeyPressSettings;
}

export interface SecureFlyoutInstallation extends SecureInstallation {
    update(this: void, actions: readonly SecureFlyoutAction[], side: SecureFlyoutSide): Result<void>;
    setKeyDown(this: void, keyDown: boolean): Result<void>;
}

const maxFlyoutSlots = 12;
const click = "OnClick";
const useKeyDown = "useOnKeyDown";
const popupRef = "kumi-popup";
const catcherRef = "kumi-catcher";
const slotPrefix = "kumi-slot";
const flyoutOwner = "kumi-secure-flyout-owner";
const flyoutCombatState = "kumi-flyout-combat";
const clickMarker = "kumi-secure-OnClick";
const defaultClicks = ["AnyUp"] as const;
const passClick = "return nil, true";
const hidePopup = `control:GetFrameRef("${popupRef}"):Hide()`;
const showCatcher = `local catcher = self:GetFrameRef("${catcherRef}")
catcher:Show()
self:Raise()
self:SetBindingClick(true, "ESCAPE", catcher:GetName())`;
const hideCatcher = `self:ClearBindings()
self:GetFrameRef("${catcherRef}"):Hide()`;

function readableFlag(value: boolean): boolean {
    return !isSecret(value) && typeof value === "boolean";
}

function pressSettings(settings: SecureKeyPressSettings) {
    const { keyDown, attribute = "metKeyDown", clicks: supplied = defaultClicks } = settings;
    const clicks = supplied as OwnedReadonlyArray<string>;
    if (!readableFlag(keyDown) || !attributeName(attribute) || attribute === useKeyDown || !readableArray(clicks)
        || clicks.some(value => isSecret(value) || typeof value !== "string"
            || (luaString.match(value, "^[A-Za-z]+Up$") === undefined && luaString.match(value, "^[A-Za-z]+Down$") === undefined))) {
        return fail("Invalid secure key press settings");
    }
    return ok({ keyDown, attribute, clicks: [...clicks] as OwnedArray<string> });
}

function pressBody(attribute: string) {
    return `local wanted = false
if button == "Keybind" then
    wanted = self:GetAttribute(${luaLiteral(attribute)}) and true or false
    button = "LeftButton"
end
local pressed = down and true or false
if pressed ~= wanted then return false end
self:SetAttribute("useOnKeyDown", pressed)`;
}

function preparePress(transaction: SecureTransaction, button: SecureButton, settings: {
    readonly keyDown: boolean; readonly attribute: string; readonly clicks: OwnedReadonlyArray<string>;
}): Result<void> {
    const attribute = transaction.write(button, settings.attribute, settings.keyDown);
    if (!attribute.ok) return attribute;
    const use = transaction.capture(button, useKeyDown);
    if (!use.ok) return use;
    const registration = transaction.claim(button, "click registration");
    if (!registration.ok) return registration;
    transaction.defer(() => button.RegisterForClicks(...settings.clicks));
    button.RegisterForClicks("AnyUp", "AnyDown");
    return ok(undefined);
}

function updateKeyDown(button: SecureButton, attribute: string, keyDown: boolean): Result<void> {
    return readableFlag(keyDown)
        ? secureUpdate(transaction => transaction.write(button, attribute, keyDown))
        : fail("Secure key down must be a readable boolean");
}

export function secureKeyPress(this: void, button: SecureButton, options: SecureKeyPressOptions): Result<SecureKeyPressInstallation> {
    const prepared = pressSettings(options);
    if (!prepared.ok) return prepared;
    const settings = prepared.value;
    return installSecure(button, click, options, ["press", settings.keyDown, settings.attribute, ...settings.clicks],
        (transaction, dispose, update) => {
            const valid = secureFrame(button, true);
            if (!valid.ok) return valid;
            const wrapped = transaction.wrap(button, click, button, pressBody(settings.attribute) + "\nreturn button");
            if (!wrapped.ok) return wrapped;
            const configured = preparePress(transaction, button, settings);
            return configured.ok ? ok({ dispose, update: keyDown => update(() => updateKeyDown(button, settings.attribute, keyDown)) }) : configured;
        });
}

function preparePassthrough(transaction: SecureTransaction, button: SecureButton, frame?: SecureFrame, control: SecureFrame = button) {
    if (frame !== undefined && control === button) {
        const reference = transaction.ref(button, popupRef, frame);
        if (!reference.ok) return reference;
    }
    const close = frame === undefined ? undefined : control === button ? hidePopup : "control:Hide()";
    return transaction.wrap(button, click, control, passClick, close);
}

export function secureClickPassthrough(this: void, button: SecureButton, options: SecureClickPassthroughOptions = {}): Result<SecureInstallation> {
    const { closeAfter } = options;
    return installSecure(button, click, options, ["passthrough", closeAfter ?? missingInput], (transaction, dispose) => {
        const valid = secureFrame(button, true);
        if (!valid.ok) return valid;
        if (closeAfter !== undefined) {
            const target = secureFrame(closeAfter);
            if (!target.ok) return target;
        }
        const wrapped = preparePassthrough(transaction, button, closeAfter);
        return wrapped.ok ? ok({ dispose }) : wrapped;
    });
}

function captureShown(transaction: SecureTransaction, frame: SecureFrame): Result<boolean> {
    const shown = reveal(frame.IsShown());
    if (typeof shown !== "boolean") return fail("Secure frame visibility is unreadable");
    transaction.defer(() => {
        if (reveal(frame.IsShown()) === shown) return;
        if (shown) frame.Show();
        else frame.Hide();
    });
    return ok(shown);
}

function prepareCatcher(transaction: SecureTransaction, popup: SecureFrame, catcher: SecureButton): Result<void> {
    const valid = secureFrame(catcher, true);
    if (!valid.ok) return valid;
    const name = namedButton(catcher);
    if (name === undefined) return fail("Escape requires a named secure catcher button");
    const bindings = transaction.claim(popup, "override bindings");
    if (!bindings.ok) return bindings;
    const registration = transaction.claim(catcher, "click registration");
    if (!registration.ok) return registration;
    const shown = captureShown(transaction, catcher);
    if (!shown.ok) return shown;
    const reference = transaction.ref(popup, catcherRef, catcher);
    if (!reference.ok) return reference;
    const caught = transaction.wrap(catcher, click, popup, "control:Hide()\nreturn false");
    if (!caught.ok) return caught;
    const show = transaction.wrap(popup, "OnShow", popup, showCatcher);
    if (!show.ok) return show;
    const hide = transaction.wrap(popup, "OnHide", popup, hideCatcher);
    if (!hide.ok) return hide;
    transaction.defer(() => catcher.RegisterForClicks(...defaultClicks));
    catcher.RegisterForClicks("AnyDown");
    transaction.defer(() => api.ClearOverrideBindings(popup));
    if (reveal(popup.IsShown()) === true) {
        catcher.Show();
        api.SetOverrideBindingClick(popup, true, "ESCAPE", name);
    } else catcher.Hide();
    return ok(undefined);
}

export function secureToggle(this: void, button: SecureButton, popup: SecureFrame,
    options: SecureToggleOptions = {}): Result<SecureInstallation> {
    const { catcher, escapeCloses = catcher !== undefined } = options;
    if (!readableFlag(escapeCloses) || button === popup || (escapeCloses && (catcher === undefined || catcher === button || catcher === popup))) {
        return fail("Secure toggle requires distinct trigger, popup and Escape catcher frames");
    }
    return installSecure(button, click, options, ["toggle", popup, catcher ?? missingInput, escapeCloses], (transaction, dispose) => {
        const trigger = secureFrame(button, true);
        if (!trigger.ok) return trigger;
        const target = secureFrame(popup, escapeCloses);
        if (!target.ok) return target;
        const shown = captureShown(transaction, popup);
        if (!shown.ok) return shown;
        const reference = transaction.ref(button, popupRef, popup);
        if (!reference.ok) return reference;
        if (escapeCloses && catcher !== undefined) {
            const close = prepareCatcher(transaction, popup, catcher);
            if (!close.ok) return close;
        }
        const wrapped = transaction.wrap(button, click, button,
            `local popup = control:GetFrameRef("${popupRef}")
if popup:IsShown() then popup:Hide() else popup:Show() end
return false`);
        return wrapped.ok ? ok({ dispose }) : wrapped;
    });
}

interface PopupLease {
    readonly catcher: SecureButton;
    readonly slots: OwnedReadonlyArray<SecureButton>;
    readonly closeOnCombat: boolean;
    readonly transaction: SecureTransaction;
    count: number;
    ready: boolean;
}

const popups = new Map<SecureFrame, PopupLease>();

function acquirePopup(transaction: SecureTransaction, popup: SecureFrame, catcher: SecureButton, slots: OwnedReadonlyArray<SecureButton>,
    closeOnCombat: boolean): Result<void> {
    const mounted = popups.get(popup);
    if (mounted !== undefined && (!mounted.ready || mounted.catcher !== catcher || mounted.slots.length !== slots.length
        || mounted.slots.some((slot, index) => slot !== slots[index]) || mounted.closeOnCombat !== closeOnCombat)) {
        return fail("Flyout popup is already in use with different settings");
    }
    if (closeOnCombat && !hasCreatedSecureStateHandler(popup)) {
        return fail("Closing a flyout on combat entry requires a SecureHandlerStateTemplate popup created by Kumi");
    }

    const lease: PopupLease = mounted ?? { catcher, slots, closeOnCombat, count: 0, ready: false, transaction: new SecureTransaction() };
    lease.count++;
    popups.set(popup, lease);
    transaction.defer(() => {
        if (lease.count > 1) {
            lease.count--;
            return;
        }
        lease.ready = false;
        const released = lease.transaction.dispose();
        if (released.ok && popups.get(popup) === lease) popups.delete(popup);
        return released;
    });
    if (mounted !== undefined) return ok(undefined);
    const setup = lease.transaction;
    const popupState = captureShown(setup, popup);
    if (!popupState.ok) return popupState;
    const owner = setup.capture(popup, "owner");
    if (!owner.ok) return owner;
    const ownerToken = setup.capture(popup, flyoutOwner);
    if (!ownerToken.ok) return ownerToken;
    const prepared = prepareCatcher(setup, popup, catcher);
    if (!prepared.ok) return prepared;
    for (let index = 0; index < slots.length; index++) {
        const slot = slots[index];
        const reference = setup.ref(popup, slotPrefix + (index + 1), slot);
        if (!reference.ok) return reference;
        const shown = captureShown(setup, slot);
        if (!shown.ok) return shown;
        for (const name of ["type", "spell", "action"]) {
            const attribute = setup.capture(slot, name);
            if (!attribute.ok) return attribute;
        }
        const pass = preparePassthrough(setup, slot, popup, popup);
        if (!pass.ok) return pass;
    }
    if (closeOnCombat) {
        const handler = setup.write(popup, "_onstate-" + flyoutCombatState, "if newstate == 1 then self:Hide() end");
        if (!handler.ok) return handler;
        const driver = registerSecureStateDriver(setup, popup, flyoutCombatState, "[combat] 1; 0");
        if (!driver.ok) return driver;
    }
    lease.ready = true;
    return ok(undefined);
}

type FlyoutNames = Required<SecureFlyoutAttributes>;

function flyoutNames(attributes: SecureFlyoutAttributes | undefined, numberOfSlots: number, pressAttribute?: string): Result<FlyoutNames> {
    const { count = "metflyout-count", spellPrefix = "metflyout-spell", actionPrefix = "metflyout-action", side = "metflyout-side" } = attributes ?? {};
    const values = [count, spellPrefix, actionPrefix, side];
    if (values.some(value => !attributeName(value))) return fail("Invalid secure flyout attribute name");
    const names = new Set([count, side, useKeyDown]);
    if (pressAttribute !== undefined) names.add(pressAttribute);
    for (let index = 1; index <= numberOfSlots; index++) {
        names.add(spellPrefix + index);
        names.add(actionPrefix + index);
    }
    if (names.size !== 3 + (pressAttribute === undefined ? 0 : 1) + numberOfSlots * 2) {
        return fail("Secure flyout attribute names must be distinct");
    }
    return ok({ count, spellPrefix, actionPrefix, side });
}

function validActions(actions: readonly SecureFlyoutAction[], side: SecureFlyoutSide, slots: number): boolean {
    const list = actions as OwnedReadonlyArray<SecureFlyoutAction>;
    return !isSecret(side) && (side === "left" || side === "up") && readableArray(actions)
        && list.length <= slots && list.every(action =>
            !isSecret(action) && typeof action === "object" && action !== null && !isSecret(action.kind)
            && (action.kind === "spell" || action.kind === "action") && positiveInteger(action.id));
}

function writeActions(transaction: SecureTransaction, button: SecureButton, actions: OwnedReadonlyArray<SecureFlyoutAction> | undefined,
    side: SecureFlyoutSide, names: FlyoutNames, slots: number): Result<void> {
    const write = actions === undefined
        ? (name: string) => transaction.capture(button, name)
        : (name: string, value?: string | number) => transaction.write(button, name, value);
    for (let index = 1; index <= slots; index++) {
        const action = actions === undefined ? undefined : actions[index - 1];
        const spell = write(names.spellPrefix + index, action?.kind === "spell" ? action.id : undefined);
        if (!spell.ok) return spell;
        const slot = write(names.actionPrefix + index, action?.kind === "action" ? action.id : undefined);
        if (!slot.ok) return slot;
    }
    const direction = write(names.side, side);
    return direction.ok ? write(names.count, actions === undefined ? undefined : actions.length) : direction;
}

function flyoutBody(names: FlyoutNames, slots: number) {
    return `local count = self:GetAttribute(${luaLiteral(names.count)})
if count and count > 0 then
    local popup = control:GetFrameRef("${popupRef}")
    local owner = self:GetAttribute("${clickMarker}")
    if popup:IsShown() and popup:GetAttribute("${flyoutOwner}") == owner then
        popup:Hide()
        return false
    end
    for index = 1, ${slots} do
        local slot = popup:GetFrameRef("${slotPrefix}" .. index)
        if index <= count then
            local spell = self:GetAttribute(${luaLiteral(names.spellPrefix)} .. index)
            local action = self:GetAttribute(${luaLiteral(names.actionPrefix)} .. index)
            slot:SetAttribute("spell", spell)
            slot:SetAttribute("action", action)
            slot:SetAttribute("type", action and "action" or "spell")
            slot:Show()
        else
            slot:SetAttribute("spell", nil)
            slot:SetAttribute("action", nil)
            slot:Hide()
        end
    end
    popup:SetAttribute("owner", self:GetName())
    popup:SetAttribute("${flyoutOwner}", owner)
    popup:SetHeight(count * 38 + 2)
    popup:ClearAllPoints()
    if self:GetAttribute(${luaLiteral(names.side)}) == "left" then
        popup:SetPoint("RIGHT", self, "LEFT", -4, 0)
    else
        popup:SetPoint("BOTTOM", self, "TOP", 0, 4)
    end
    popup:Show()
    popup:Raise()
    return false
end`;
}

export function secureFlyout(this: void, button: SecureButton, options: SecureFlyoutOptions): Result<SecureFlyoutInstallation> {
    const { popup, catcher, slots: suppliedSlots, actions: suppliedActions, closeOnCombat = false, side = "up", attributes, keyPress } = options;
    const slots = suppliedSlots as OwnedReadonlyArray<SecureButton>;
    const actions = suppliedActions as OwnedReadonlyArray<SecureFlyoutAction> | undefined;
    if (!readableArray(slots) || slots.length === 0 || slots.length > maxFlyoutSlots
        || new Set<SecureFrame>([button, popup, catcher, ...slots]).size !== slots.length + 3
        || !readableFlag(closeOnCombat) || isSecret(actions) || !validActions(actions ?? [], side, slots.length)) {
        return fail("Secure flyout requires one to twelve distinct slots and a valid action list");
    }
    const prepared = keyPress === undefined ? ok(undefined) : pressSettings(keyPress);
    if (!prepared.ok) return prepared;
    const press = prepared.value;
    const named = flyoutNames(attributes, slots.length, press?.attribute);
    if (!named.ok) return named;
    const names = named.value;
    const clicks = press === undefined ? [] : press.clicks;
    const actionIdentity = actions === undefined ? [missingInput]
        : actions.flatMap(action => [action.kind, action.id]) as OwnedArray<string | number>;
    const identity = ["flyout", popup, catcher, closeOnCombat, side, names.count, names.spellPrefix, names.actionPrefix, names.side,
        press?.keyDown ?? missingInput, press?.attribute ?? missingInput, clicks.length, ...clicks,
        slots.length, ...slots, ...actionIdentity];
    return installSecure(button, click, options, identity, (transaction, dispose, update) => {
        for (const frame of [button, popup, catcher, ...slots]) {
            const valid = secureFrame(frame, frame === button || frame === popup || frame === catcher);
            if (!valid.ok) return valid;
        }
        const popupSetup = acquirePopup(transaction, popup, catcher, [...slots] as OwnedArray<SecureButton>, closeOnCombat);
        if (!popupSetup.ok) return popupSetup;
        const ref = transaction.ref(button, popupRef, popup);
        if (!ref.ok) return ref;
        const body = flyoutBody(names, slots.length);
        const before = press === undefined ? body : pressBody(press.attribute) + "\n" + body + "\nreturn button";
        const wrapped = transaction.wrap(button, click, button, before);
        if (!wrapped.ok) return wrapped;
        const owner = button.GetAttribute(clickMarker);
        transaction.defer(() => {
            const current = popup.GetAttribute(flyoutOwner);
            if (!isSecret(current) && current === owner && reveal(popup.IsShown()) === true) popup.Hide();
        });
        if (press !== undefined) {
            const configured = preparePress(transaction, button, press);
            if (!configured.ok) return configured;
        }
        const written = writeActions(transaction, button, actions, side, names, slots.length);
        if (!written.ok) return written;
        return ok({
            dispose,
            update: (next, direction) => update(() => validActions(next, direction, slots.length)
                ? secureUpdate(changes => writeActions(changes, button, next as OwnedReadonlyArray<SecureFlyoutAction>, direction, names, slots.length))
                : fail("Invalid secure flyout action list or direction")),
            setKeyDown: keyDown => update(() => press === undefined ? fail("The flyout has no key press configuration")
                : updateKeyDown(button, press.attribute, keyDown)),
        });
    });
}
