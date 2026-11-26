
import { fail, ok, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import { api, createAnimation, createFrame, createProtectedLayoutUpdate, reveal, type Button, type EventApi, type Frame, type FrameMap, type Texture } from "@kumi/wow";
import { presets } from "@kumi/animation";
import { actionCooldown, actionIcon, actionOnCursor, canEdit } from "./actions";
import type { BarCommands } from "./commands";
import { readAppearance, readSlot, slotKeys, type Action, type Appearance, type BarStore } from "./state";

interface DragScripts {
    SetScript(this: object, event: "OnReceiveDrag" | "OnDragStart" | "OnDragStop" | "OnUpdate", callback?: (this: void) => void): void;
}
type ActionButton = Button & DragScripts & {
    SetAttribute(this: object, key: string, value?: string | number | boolean): void;
};

interface ButtonSlot {
    readonly button: ActionButton;
    readonly edge: Texture;
    readonly icon: Texture;
    readonly cooldown: FrameMap["Cooldown"];
    action?: Action;
    iconId?: number;
    time?: ReturnType<typeof actionCooldown>;
}

export interface Hud {
    sync(this: void): Result<void>;
}

const gap = 4;
const pad = 5;
const controlSize = 24;
const white = "Interface\\Buttons\\WHITE8X8";

function setBorder(texture: Texture, hot: boolean) {
    if (hot) texture.SetColorTexture(0.94, 0.75, 0.41, 1);
    else texture.SetColorTexture(0.25, 0.33, 0.42, 1);
}

function showText(button: Button, text: string) {
    const tooltip = api.GameTooltip;
    if (tooltip === undefined) return;
    tooltip.SetOwner(button, "ANCHOR_TOP");
    tooltip.SetText(text);
    tooltip.Show();
}

function showTooltip(slot: ButtonSlot) {
    const tooltip = api.GameTooltip;
    const action = slot.action;
    if (tooltip === undefined) return;
    if (action === undefined) {
        showText(slot.button, "Empty slot. Drag an action here.");
        return;
    }
    tooltip.SetOwner(slot.button, "ANCHOR_TOP");
    if (action.kind === "spell") tooltip.SetSpellByID(action.id);
    else if (action.kind === "toy" && tooltip.SetToyByItemID !== undefined) tooltip.SetToyByItemID(action.id);
    else tooltip.SetItemByID(action.id);
    tooltip.Show();
}

function paintIcon(slot: ButtonSlot, force = false) {
    const action = slot.action;
    const icon = action === undefined ? undefined : actionIcon(action);
    if (!force && slot.iconId === icon) return;
    slot.iconId = icon;
    if (icon === undefined) slot.icon.SetColorTexture(0.055, 0.083, 0.128, 1);
    else slot.icon.SetTexture(icon);
}

function setAction(slot: ButtonSlot, action?: Action) {
    const button = slot.button;
    button.SetAttribute("item", action?.kind === "item" ? "item:" + String(action.id) : undefined);
    button.SetAttribute("toy", action?.kind === "toy" ? action.id : undefined);
    button.SetAttribute("spell", action?.kind === "spell" ? action.id : undefined);
    button.SetAttribute("type", action?.kind);
    slot.action = action;
    paintIcon(slot, true);
}

function paintCooldown(slot: ButtonSlot) {
    const time = slot.action === undefined ? undefined : actionCooldown(slot.action);
    const previous = slot.time;
    if (previous?.start === time?.start && previous?.duration === time?.duration && previous?.rate === time?.rate) return;
    slot.time = time;
    if (time === undefined) slot.cooldown.Clear();
    else slot.cooldown.SetCooldown(time.start, time.duration, time.rate);
}

function makeControl(parent: Frame, glyph: string, tooltip: string) {
    const button = createFrame("Button", undefined, parent) as Button & DragScripts;
    button.SetSize(controlSize, controlSize);
    const edge = button.CreateTexture(undefined, "BACKGROUND");
    edge.SetAllPoints(button);
    setBorder(edge, false);
    const face = button.CreateTexture(undefined, "BORDER");
    face.SetPoint("TOPLEFT", button, "TOPLEFT", 1, -1);
    face.SetPoint("BOTTOMRIGHT", button, "BOTTOMRIGHT", -1, 1);
    face.SetColorTexture(0.09, 0.13, 0.19, 1);
    const label = button.CreateFontString(undefined, "OVERLAY", "GameFontNormal");
    label.SetPoint("CENTER", button, "CENTER", 0, 0);
    label.SetTextColor(0.67, 0.75, 0.86);
    label.SetText(glyph);
    button.SetScript("OnEnter", () => { setBorder(edge, true); showText(button, tooltip); });
    button.SetScript("OnLeave", () => { setBorder(edge, false); api.GameTooltip?.Hide(); });
    return button;
}

function position(bar: Frame, x: number, y: number) {
    bar.ClearAllPoints();
    bar.SetPoint("BOTTOM", api.UIParent, "BOTTOM", x, y);
}

interface DragOrigin {
    readonly cursorX: number;
    readonly cursorY: number;
    readonly scale: number;
    readonly fromX: number;
    readonly fromY: number;
}

export function mountHud(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore,
    commands: BarCommands, edit: (this: void) => void): Result<Hud> {
    if (!canEdit()) return fail("The action bar must mount outside combat.");

    const bar = createFrame("Frame", undefined, api.UIParent, "BackdropTemplate");
    bar.SetFrameStrata("MEDIUM");
    bar.SetClampedToScreen(true);
    bar.SetBackdrop({ bgFile: white, edgeFile: white, edgeSize: 1 });
    bar.SetBackdropColor(0.055, 0.079, 0.115, 0.98);
    bar.SetBackdropBorderColor(0.25, 0.33, 0.42, 1);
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

    const grip = makeControl(bar, "⋮", "Move bar");
    const gear = makeControl(bar, "⚙", "Edit Kumi Demo");
    gear.SetScript("OnClick", () => { edit(); });

    const slots: ButtonSlot[] = [];
    let hovered: ButtonSlot | undefined;
    function pointerFeedback() {
        const slot = hovered;
        if (slot === undefined) return;
        const dropping = canEdit() && actionOnCursor() !== undefined;
        setBorder(slot.edge, dropping);
        if (dropping) showText(slot.button, "Drop to assign");
        else showTooltip(slot);
    }

    for (let index = 0; index < slotKeys.length; index += 1) {
        const slotIndex = index;
        const button = createFrame("Button", undefined, bar, "SecureActionButtonTemplate") as ActionButton;
        button.SetAttribute("useOnKeyDown", false);
        button.RegisterForClicks("LeftButtonUp");
        button.RegisterForDrag("LeftButton");
        const edge = button.CreateTexture(undefined, "BACKGROUND");
        edge.SetAllPoints(button);
        setBorder(edge, false);
        const icon = button.CreateTexture(undefined, "ARTWORK");
        icon.SetPoint("TOPLEFT", button, "TOPLEFT", 2, -2);
        icon.SetPoint("BOTTOMRIGHT", button, "BOTTOMRIGHT", -2, 2);
        icon.SetTexCoord(0.08, 0.92, 0.08, 0.92);
        icon.SetColorTexture(0.055, 0.083, 0.128, 1);
        const pulse = createAnimation(icon, presets.popIn(), { scope,
            motion: () => store.field("reducedMotion").value ? "reduced" : "full" });
        const cooldown = createFrame("Cooldown", undefined, button, "CooldownFrameTemplate");
        cooldown.SetAllPoints(button);
        cooldown.EnableMouse(false);
        const slot: ButtonSlot = { button, edge, icon, cooldown };
        button.SetScript("OnEnter", () => { hovered = slot; pointerFeedback(); });
        button.SetScript("OnLeave", () => { hovered = undefined; setBorder(edge, false); api.GameTooltip?.Hide(); });
        button.SetScript("OnReceiveDrag", () => {
            if (!canEdit()) return;
            const dropped = commands.drop(slotIndex);
            if (!dropped.ok) {
                showText(button, dropped.reason);
                return;
            }
            if (dropped.value && pulse.ok) pulse.value.play();
            pointerFeedback();
        });
        slots.push(slot);
    }

    let currentLayout: Appearance | undefined;
    let drag: DragOrigin | undefined;
    let placeAfterCombat = false;

    const update = createProtectedLayoutUpdate(() => {
        const state = store.snapshot();
        const layout = readAppearance(state);
        const previous = currentLayout;
        const geometryChanged = previous === undefined || layout.count !== previous.count
            || layout.size !== previous.size || layout.vertical !== previous.vertical;
        if (previous === undefined || layout.x !== previous.x || layout.y !== previous.y || placeAfterCombat) {
            position(bar, layout.x, layout.y);
            placeAfterCombat = false;
        }
        if (previous === undefined || layout.opacity !== previous.opacity) bar.SetAlpha(layout.opacity / 100);
        if (geometryChanged) {
            const length = layout.count * layout.size + (layout.count - 1) * gap;
            bar.SetSize(layout.vertical ? Math.max(layout.size, controlSize) + 2 * pad
                : length + 2 * (controlSize + gap) + 2 * pad,
            layout.vertical ? length + 2 * (controlSize + gap) + 2 * pad : layout.size + 2 * pad);
            grip.ClearAllPoints();
            gear.ClearAllPoints();
            if (layout.vertical) {
                grip.SetPoint("TOP", bar, "TOP", 0, -pad);
                gear.SetPoint("BOTTOM", bar, "BOTTOM", 0, pad);
            } else {
                grip.SetPoint("LEFT", bar, "LEFT", pad, 0);
                gear.SetPoint("RIGHT", bar, "RIGHT", -pad, 0);
            }
        }
        for (let index = 0; index < slotKeys.length; index += 1) {
            const native = slots[index];
            const action = index < layout.count ? readSlot(state[slotKeys[index]]) : undefined;
            if (native.action?.kind !== action?.kind || native.action?.id !== action?.id) {
                setAction(native, action);
                paintCooldown(native);
            }
            if (!geometryChanged) continue;
            const space = controlSize + gap + index * (layout.size + gap);
            native.button.ClearAllPoints();
            native.button.SetPoint("TOPLEFT", bar, "TOPLEFT", pad + (layout.vertical ? 0 : space),
                -pad - (layout.vertical ? space : 0));
            native.button.SetSize(layout.size, layout.size);
            native.button.SetShown(index < layout.count);
        }
        currentLayout = layout;
    }, { scope, label: "Kumi Demo action bar" });
    if (!update.ok) return update;

    function repaint() {
        for (const slot of slots) {
            if (slot.action === undefined) continue;
            paintIcon(slot);
            paintCooldown(slot);
        }
    }

    function stopDrag() {
        const start = drag;
        drag = undefined;
        grip.SetScript("OnUpdate", undefined);
        return start;
    }

    function cursorOffset(start: DragOrigin) {
        const [rawX, rawY] = api.GetCursorPosition();
        const x = reveal(rawX);
        const y = reveal(rawY);
        if (x === undefined || y === undefined) return undefined;
        return { x: start.fromX + (x - start.cursorX) / start.scale, y: start.fromY + (y - start.cursorY) / start.scale };
    }

    grip.RegisterForDrag("LeftButton");
    grip.SetScript("OnDragStart", () => {
        if (!canEdit()) return;
        const [rawX, rawY] = api.GetCursorPosition();
        const x = reveal(rawX);
        const y = reveal(rawY);
        const scale = reveal(bar.GetEffectiveScale());
        if (x === undefined || y === undefined || scale === undefined || scale <= 0) return;
        const layout = readAppearance(store.snapshot());
        drag = { cursorX: x, cursorY: y, scale, fromX: layout.x, fromY: layout.y };
        grip.SetScript("OnUpdate", () => {
            const start = drag;
            if (start === undefined || !canEdit()) return;
            const offset = cursorOffset(start);
            if (offset !== undefined) position(bar, offset.x, offset.y);
        });
    });
    grip.SetScript("OnDragStop", () => {
        const start = stopDrag();
        if (start === undefined) return;
        placeAfterCombat = true;
        const offset = canEdit() ? cursorOffset(start) : undefined;
        const saved = offset === undefined ? update.value.request() : commands.appearance(offset);
        if (!saved.ok) {
            update.value.request();
            api.geterrorhandler()(saved.reason);
        }
    });
    scope.onDispose(() => { stopDrag(); });

    const subscriptions = [
        events.on(scope, "BAG_UPDATE_DELAYED", repaint),
        events.on(scope, "BAG_UPDATE_COOLDOWN", repaint),
        events.on(scope, "SPELL_UPDATE_COOLDOWN", repaint),
        events.on(scope, "SPELLS_CHANGED", repaint),
        events.on(scope, "TOYS_UPDATED", repaint),
        events.on(scope, "GET_ITEM_INFO_RECEIVED", repaint),
        events.on(scope, "CURSOR_CHANGED", pointerFeedback),
        events.on(scope, "PLAYER_REGEN_DISABLED", () => {
            if (stopDrag() !== undefined) {
                placeAfterCombat = true;
                return update.value.request();
            }
        }),
    ];
    for (const subscription of subscriptions) if (!subscription.ok) return subscription;
    const first = update.value.request();
    return first.ok ? ok({ sync: update.value.request }) : first;
}
