
import { fail, ok, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import { api, createFrame, createProtectedLayoutUpdate, type Button, type EventApi, type FrameMap, type Texture } from "@kumi/wow";
import { actionCooldown, actionIcon, canEdit } from "./actions";
import { readAppearance, readSlot, slotKeys, type Action, type BarStore } from "./state";

type ActionButton = Button & {
    SetAttribute(this: object, key: string, value?: string | number | boolean): void;
};

interface ButtonSlot {
    readonly button: ActionButton;
    readonly icon: Texture;
    readonly cooldown: FrameMap["Cooldown"];
    action?: Action;
}

export interface Hud {
    sync(this: void): Result<void>;
}

const gap = 4;
const pad = 5;
const editWidth = 44;

function showTooltip(slot: ButtonSlot) {
    const tooltip = api.GameTooltip;
    const action = slot.action;
    if (tooltip === undefined) return;
    tooltip.SetOwner(slot.button, "ANCHOR_TOP");
    if (action?.kind === "spell") tooltip.SetSpellByID(action.id);
    else if (action !== undefined) tooltip.SetItemByID(action.id);
    else tooltip.SetText("Empty slot. Open Edit to assign an action.");
    tooltip.Show();
}

function setAction(slot: ButtonSlot, action?: Action) {
    const button = slot.button;
    button.SetAttribute("item", action?.kind === "item" ? "item:" + String(action.id) : undefined);
    button.SetAttribute("toy", action?.kind === "toy" ? action.id : undefined);
    button.SetAttribute("spell", action?.kind === "spell" ? action.id : undefined);
    button.SetAttribute("type", action?.kind);
    slot.action = action;
    slot.icon.SetTexture(actionIcon(action));
    slot.icon.SetDesaturated(action === undefined);
    slot.icon.SetAlpha(action === undefined ? 0.30 : 1);
}

function paintCooldown(slot: ButtonSlot) {
    const time = slot.action === undefined ? undefined : actionCooldown(slot.action);
    if (time === undefined) slot.cooldown.Clear();
    else slot.cooldown.SetCooldown(time.start, time.duration, time.rate);
}

export function mountHud(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore, edit: (this: void) => void): Result<Hud> {
    if (!canEdit()) return fail("The action bar must mount outside combat.");

    const bar = createFrame("Frame", undefined, api.UIParent, "BackdropTemplate");
    bar.SetFrameStrata("MEDIUM");
    bar.SetClampedToScreen(true);
    bar.SetBackdrop({ bgFile: "Interface\\Buttons\\WHITE8X8", edgeFile: "Interface\\Buttons\\WHITE8X8", edgeSize: 1 });
    bar.SetBackdropColor(0.055, 0.079, 0.115, 0.98);
    bar.SetBackdropBorderColor(0.38, 0.51, 0.66, 0.6);
    scope.onDispose(() => {
        if (canEdit()) {
            bar.Hide();
            return;
        }
        // The module scope is closing. Give the deferred hide its own short-lived scope.
        const cleanup = runtime.scope();
        const defer = createProtectedLayoutUpdate(() => {
            bar.Hide();
            const closed = cleanup.dispose();
            if (!closed.ok) return closed;
        }, { scope: cleanup, label: "Hide Kumi Demo after combat" });
        if (!defer.ok) {
            cleanup.dispose();
            return defer;
        }
        return defer.value.request();
    });

    const slots: ButtonSlot[] = [];
    for (const _key of slotKeys) {
        const button = createFrame("Button", undefined, bar, "SecureActionButtonTemplate") as ActionButton;
        button.SetAttribute("useOnKeyDown", false);
        button.RegisterForClicks("LeftButtonUp");
        const icon = button.CreateTexture(undefined, "ARTWORK");
        icon.SetAllPoints(button);
        icon.SetTexCoord(0.08, 0.92, 0.08, 0.92);
        button.SetHighlightTexture("Interface\\Buttons\\ButtonHilight-Square");
        const cooldown = createFrame("Cooldown", undefined, button, "CooldownFrameTemplate");
        cooldown.SetAllPoints(button);
        cooldown.EnableMouse(false);
        const slot: ButtonSlot = { button, icon, cooldown };
        button.SetScript("OnEnter", () => { showTooltip(slot); });
        button.SetScript("OnLeave", () => { api.GameTooltip?.Hide(); });
        slots.push(slot);
    }

    const gear = createFrame("Button", undefined, bar, "UIPanelButtonTemplate");
    gear.SetSize(editWidth, 24);
    gear.SetText("Edit");
    gear.SetScript("OnClick", () => { edit(); });
    gear.SetScript("OnEnter", () => {
        const tooltip = api.GameTooltip;
        if (tooltip === undefined) return;
        tooltip.SetOwner(gear, "ANCHOR_TOP");
        tooltip.SetText("Kumi Demo");
        tooltip.Show();
    });
    gear.SetScript("OnLeave", () => { api.GameTooltip?.Hide(); });

    const update = createProtectedLayoutUpdate(() => {
        const state = store.snapshot();
        const layout = readAppearance(state);
        const length = layout.count * layout.size + (layout.count - 1) * gap;
        bar.ClearAllPoints();
        bar.SetPoint("BOTTOM", api.UIParent, "BOTTOM", layout.x, layout.y);
        bar.SetSize(layout.vertical ? Math.max(layout.size, editWidth) + 2 * pad : length + editWidth + gap + 2 * pad,
            layout.vertical ? length + 24 + gap + 2 * pad : layout.size + 2 * pad);
        bar.SetAlpha(layout.opacity / 100);
        for (let index = 0; index < slotKeys.length; index += 1) {
            const native = slots[index];
            const action = index < layout.count ? readSlot(state[slotKeys[index]]) : undefined;
            setAction(native, action);
            native.button.ClearAllPoints();
            const space = index * (layout.size + gap);
            native.button.SetPoint("TOPLEFT", bar, "TOPLEFT", pad + (layout.vertical ? 0 : space), -pad - (layout.vertical ? space : 0));
            native.button.SetSize(layout.size, layout.size);
            native.button.SetShown(index < layout.count);
            paintCooldown(native);
        }
        gear.ClearAllPoints();
        if (layout.vertical) gear.SetPoint("BOTTOM", bar, "BOTTOM", 0, pad);
        else gear.SetPoint("RIGHT", bar, "RIGHT", -pad, 0);
    }, { scope, label: "Kumi Demo action bar" });
    if (!update.ok) return update;

    function repaint() {
        for (const slot of slots) {
            if (slot.action === undefined) continue;
            const icon = actionIcon(slot.action);
            slot.icon.SetTexture(icon);
            paintCooldown(slot);
        }
    }

    const subscriptions = [
        events.on(scope, "BAG_UPDATE_DELAYED", repaint),
        events.on(scope, "BAG_UPDATE_COOLDOWN", repaint),
        events.on(scope, "SPELL_UPDATE_COOLDOWN", repaint),
        events.on(scope, "SPELLS_CHANGED", repaint),
        events.on(scope, "TOYS_UPDATED", repaint),
        events.on(scope, "GET_ITEM_INFO_RECEIVED", repaint),
    ];
    for (const subscription of subscriptions) if (!subscription.ok) return subscription;
    const first = update.value.request();
    return first.ok ? ok({ sync: update.value.request }) : first;
}
