
import { fail, ok, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import { api, createAnimation, createFrame, createProtectedLayoutUpdate, physicalPixel, readCooldownTiming, reveal, snapPixel, type Button, type CooldownTiming, type EventApi, type Frame, type FrameMap, type Texture } from "@kumi/wow";
import { presets } from "@kumi/animation";
import { actionIcon, actionOnCursor, canEdit } from "./actions";
import { drawGlyph, pixelAligned, rounded } from "../../../shared/api/native-art";
import { readAppearance, readSlot, slotKeys, type Action, type Appearance, type BarStore } from "../model/state";

interface DragScripts {
    SetScript(this: object, event: "OnReceiveDrag" | "OnDragStart" | "OnDragStop" | "OnUpdate", callback?: (this: void) => void): void;
}
type ActionButton = Button & DragScripts & {
    SetAttribute(this: object, key: string, value?: string | number | boolean): void;
};

interface ButtonSlot {
    readonly button: ActionButton;
    readonly edge: Texture;
    readonly face: Texture;
    readonly icon: Texture;
    readonly cooldown: FrameMap["Cooldown"];
    action?: Action;
    iconId?: number;
    time?: CooldownTiming;
}

export interface HudCommands {
    drop(this: void, index: number): Result<boolean>;
    appearance(this: void, patch: Partial<Appearance>): Result<void>;
}

const gap = 5;
const pad = 6;
const controlSize = 28;
const controlGap = 8;

function setBorder(texture: Texture, hot: boolean) {
    if (hot) texture.SetVertexColor(0.94, 0.75, 0.41, 1);
    else texture.SetVertexColor(0.33, 0.4, 0.51, 1);
}

function inset(texture: Texture, outer: Texture, width: number) {
    texture.ClearAllPoints();
    texture.SetPoint("TOPLEFT", outer, "TOPLEFT", width, -width);
    texture.SetPoint("BOTTOMRIGHT", outer, "BOTTOMRIGHT", -width, width);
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
    if (icon !== undefined) slot.icon.SetTexture(icon);
    slot.icon.SetShown(icon !== undefined);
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
    const action = slot.action;
    const time = action === undefined ? undefined : readCooldownTiming(action.kind, action.id);
    const previous = slot.time;
    if (previous?.start === time?.start && previous?.duration === time?.duration && previous?.rate === time?.rate) return;
    slot.time = time;
    if (time === undefined) slot.cooldown.Clear();
    else slot.cooldown.SetCooldown(time.start, time.duration, time.rate);
}

function makeControl(parent: Frame, glyph: string, tooltip: string) {
    const button = createFrame("Button", undefined, parent) as Button & DragScripts;
    button.SetSize(controlSize, controlSize);
    const edge = rounded.create(button, 6);
    edge.SetAllPoints(button);
    setBorder(edge, false);
    const face = rounded.create(button, 4, false, "BORDER");
    face.SetVertexColor(0.106, 0.145, 0.2, 1);
    pixelAligned(edge);
    pixelAligned(face);
    drawGlyph(button, glyph, 20);
    button.SetScript("OnEnter", () => { setBorder(edge, true); showText(button, tooltip); });
    button.SetScript("OnLeave", () => { setBorder(edge, false); api.GameTooltip?.Hide(); });
    return { button, edge, face };
}

function position(bar: Frame, x: number, y: number, pixel: number) {
    const parent = api.UIParent as Frame;
    const available = reveal(parent.GetWidth());
    const width = reveal(bar.GetWidth());
    bar.ClearAllPoints();
    if (available === undefined || width === undefined) bar.SetPoint("BOTTOM", parent, "BOTTOM", x, y);
    else bar.SetPoint("BOTTOMLEFT", parent, "BOTTOMLEFT", snapPixel((available - width) / 2 + x, pixel), snapPixel(y, pixel));
}

interface DragOrigin {
    readonly cursorX: number;
    readonly cursorY: number;
    readonly scale: number;
    readonly fromX: number;
    readonly fromY: number;
}

function mountHud(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore,
    commands: HudCommands, edit: (this: void) => void): Result<void> {
    if (!canEdit()) return fail("The action bar must mount outside combat.");

    const bar = createFrame("Frame", undefined, api.UIParent);
    bar.SetFrameStrata("MEDIUM");
    bar.SetClampedToScreen(true);
    const trayEdge = rounded.create(bar, 8);
    setBorder(trayEdge, false);
    const tray = rounded.create(bar, 6, false, "BORDER");
    tray.SetVertexColor(0.063, 0.09, 0.13, 1);
    pixelAligned(trayEdge);
    pixelAligned(tray);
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

    const gripArt = makeControl(bar, "Grip", "Move bar");
    const gearArt = makeControl(bar, "Gear", "Edit Kumi Demo");
    const { button: grip } = gripArt;
    const { button: gear } = gearArt;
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
        const edge = rounded.create(button, 6);
        edge.SetAllPoints(button);
        setBorder(edge, false);
        const face = rounded.create(button, 4, false, "BORDER");
        face.SetVertexColor(0.051, 0.078, 0.125, 1);
        pixelAligned(edge);
        pixelAligned(face);
        const icon = button.CreateTexture(undefined, "ARTWORK");
        icon.SetTexCoord(0.08, 0.92, 0.08, 0.92);
        pixelAligned(icon);
        icon.Hide();
        const mask = button.CreateMaskTexture();
        mask.SetAllPoints(icon);
        if (rounded.applyMask(mask, 4)) icon.AddMaskTexture(mask);
        const pulse = createAnimation(icon, presets.popIn(), { scope,
            motion: () => store.field("reducedMotion").value ? "reduced" : "full" });
        const cooldown = createFrame("Cooldown", undefined, button, "CooldownFrameTemplate");
        cooldown.SetAllPoints(button);
        cooldown.EnableMouse(false);
        const slot: ButtonSlot = { button, edge, face, icon, cooldown };
        button.SetScript("OnEnter", () => { hovered = slot; pointerFeedback(); });
        button.SetScript("OnLeave", () => { hovered = undefined; setBorder(edge, false); api.GameTooltip?.Hide(); });
        button.SetScript("OnReceiveDrag", () => {
            if (!canEdit()) return;
            const dropped = commands.drop(slotIndex);
            if (!dropped.ok) {
                showText(button, dropped.reason);
                return;
            }
            if (dropped.value) {
                // Commit an accepted secure drag before returning from its native event.
                const committed = requestLayout();
                if (!committed.ok) {
                    showText(button, committed.reason);
                    return;
                }
                if (pulse.ok) pulse.value.play();
            }
            pointerFeedback();
        });
        slots.push(slot);
    }

    let currentLayout: Appearance | undefined;
    let currentPixel = 1;
    let drag: DragOrigin | undefined;
    let placeAfterCombat = false;

    const update = createProtectedLayoutUpdate(() => {
        const state = store.snapshot();
        const layout = readAppearance(state);
        const previous = currentLayout;
        const pixel = physicalPixel(bar);
        const pixelChanged = previous === undefined || currentPixel !== pixel;
        currentPixel = pixel;
        const geometryChanged = previous === undefined || layout.count !== previous.count
            || layout.size !== previous.size || layout.vertical !== previous.vertical || pixelChanged;
        if (previous === undefined || layout.opacity !== previous.opacity) bar.SetAlpha(layout.opacity / 100);
        if (geometryChanged) {
            const cell = snapPixel(layout.size, pixel);
            const gutter = snapPixel(gap, pixel);
            const handle = snapPixel(controlSize, pixel);
            const padding = snapPixel(pad, pixel);
            const controlInset = handle + snapPixel(controlGap, pixel);
            const firstSlot = controlInset + padding;
            const across = Math.max(cell, handle) + 2 * padding;
            const cellCenter = snapPixel((across - cell) / 2, pixel);
            const handleCenter = snapPixel((across - handle) / 2, pixel);
            if (pixelChanged) {
                inset(tray, trayEdge, pixel);
                inset(gripArt.face, gripArt.edge, pixel);
                inset(gearArt.face, gearArt.edge, pixel);
                grip.SetSize(handle, handle);
                gear.SetSize(handle, handle);
            }
            const length = layout.count * cell + (layout.count - 1) * gutter + 2 * firstSlot;
            bar.SetSize(layout.vertical ? across : length, layout.vertical ? length : across);
            trayEdge.ClearAllPoints();
            trayEdge.SetPoint("TOPLEFT", bar, "TOPLEFT", layout.vertical ? 0 : controlInset, layout.vertical ? -controlInset : 0);
            trayEdge.SetPoint("BOTTOMRIGHT", bar, "BOTTOMRIGHT", layout.vertical ? 0 : -controlInset, layout.vertical ? controlInset : 0);
            grip.ClearAllPoints();
            gear.ClearAllPoints();
            if (layout.vertical) {
                grip.SetPoint("TOPLEFT", bar, "TOPLEFT", handleCenter, 0);
                gear.SetPoint("BOTTOMLEFT", bar, "BOTTOMLEFT", handleCenter, 0);
            } else {
                grip.SetPoint("TOPLEFT", bar, "TOPLEFT", 0, -handleCenter);
                gear.SetPoint("TOPRIGHT", bar, "TOPRIGHT", 0, -handleCenter);
            }
            for (let index = 0; index < slots.length; index += 1) {
                const native = slots[index];
                if (pixelChanged) {
                    inset(native.face, native.edge, pixel);
                    inset(native.icon, native.edge, pixel * 2);
                }
                const space = firstSlot + index * (cell + gutter);
                native.button.ClearAllPoints();
                native.button.SetPoint("TOPLEFT", bar, "TOPLEFT", layout.vertical ? cellCenter : space, layout.vertical ? -space : -cellCenter);
                native.button.SetSize(cell, cell);
                native.button.SetShown(index < layout.count);
            }
        }
        if (geometryChanged || previous?.x !== layout.x || previous?.y !== layout.y || placeAfterCombat) {
            position(bar, layout.x, layout.y, pixel);
            placeAfterCombat = false;
        }
        for (let index = 0; index < slotKeys.length; index += 1) {
            const native = slots[index];
            const action = index < layout.count ? readSlot(state[slotKeys[index]]) : undefined;
            if (native.action?.kind !== action?.kind || native.action?.id !== action?.id) {
                setAction(native, action);
                paintCooldown(native);
            }
        }
        currentLayout = layout;
    }, { scope, label: "Kumi Demo action bar" });
    if (!update.ok) return update;
    const layout = update.value;

    function requestLayout() {
        return layout.request();
    }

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
            if (offset !== undefined) position(bar, offset.x, offset.y, currentPixel);
        });
    });
    grip.SetScript("OnDragStop", () => {
        const start = stopDrag();
        if (start === undefined) return;
        placeAfterCombat = true;
        const offset = canEdit() ? cursorOffset(start) : undefined;
        const saved = offset === undefined ? ok(undefined) : commands.appearance(offset);
        // Restore the persisted anchor even when a short drag leaves its coordinates unchanged.
        const placed = requestLayout();
        if (!saved.ok) api.geterrorhandler()(saved.reason);
        else if (!placed.ok) api.geterrorhandler()(placed.reason);
    });
    scope.onDispose(() => { stopDrag(); });

    const subscriptions = [
        events.on(scope, "UI_SCALE_CHANGED", () => { requestLayout(); }),
        events.on(scope, "DISPLAY_SIZE_CHANGED", () => { requestLayout(); }),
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
                return requestLayout();
            }
        }),
    ];
    for (const subscription of subscriptions) if (!subscription.ok) return subscription;
    const renderKeys = [...slotKeys, "count", "size", "opacity", "vertical", "x", "y"] as const;
    const fields = renderKeys.map(key => store.field(key));
    const watched = scope.watch(() => fields.map(field => field.value), () => {
        const rendered = requestLayout();
        if (!rendered.ok) return rendered;
    }, true);
    return watched.ok ? ok(undefined) : watched;
}

export function startHud(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore,
    commands: HudCommands, edit: (this: void) => void): Result<void> {
    const start = createProtectedLayoutUpdate(() => {
        const mounted = mountHud(runtime, scope, events, store, commands, edit);
        if (!mounted.ok) return mounted;
    }, { scope, label: "Mount Kumi Demo" });
    return start.ok ? start.value.request() : start;
}
