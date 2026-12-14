import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import {
    asTexture,
    canAccessRegion,
    isCombatLocked,
    readFrameHeight,
    readFrameScale,
    readFrameShown,
    readFrameWidth,
} from "./frame-access";
import type { Button, Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { hookScript, hookSecureMethod, hookSecureFunction } from "./native-hooks";
import { readNativeAnchor } from "./native-placement";
import { readNativeSkinRegion, type NativeWindowSkin } from "./native-window-skin";
import { protect } from "./protect";

export type StockButtonRailKind = "bags" | "micro";

interface RailHost extends Frame {
    Layout(this: RailHost): void;
    UpdateScale?(this: RailHost): void;
    IsDirectionLeft?(this: RailHost): boolean;
    IsDirectionUp?(this: RailHost): boolean;
}

interface BagRailButton extends Button {
    UpdateTextures?(this: BagRailButton): void;
}

interface RailEditMode extends Frame {
    IsEditModeActive?(this: RailEditMode): boolean;
}

interface RailEventRegistry {
    RegisterCallback(this: RailEventRegistry, event: string, handler: (this: void) => void, owner: object): void;
    UnregisterCallback(this: RailEventRegistry, event: string, owner: object): void;
}

export interface StockRailButton {
    readonly id: string;
    readonly button: Button;
}

export interface StockButtonRail {
    readonly host: Frame;
    readonly parent: Frame;
    readonly layoutContainer?: Frame;
    readonly vertical: boolean;
    readonly reversed: boolean;
    readonly corner: "BOTTOMLEFT" | "BOTTOMRIGHT" | "TOPLEFT" | "TOPRIGHT";
    readonly buttons: readonly StockRailButton[];
}

const bagButtons = [
    "MainMenuBarBackpackButton",
    "BagBarExpandToggle",
    "CharacterBag0Slot",
    "CharacterBag1Slot",
    "CharacterBag2Slot",
    "CharacterBag3Slot",
    "CharacterReagentBag0Slot",
    "KeyRingButton",
] as const;
const microButtons = [
    "CharacterMicroButton",
    "ProfessionMicroButton",
    "SpellbookMicroButton",
    "TalentMicroButton",
    "LegacyMicroButton",
    "AchievementMicroButton",
    "QuestLogMicroButton",
    "HousingMicroButton",
    "GuildMicroButton",
    "SocialsMicroButton",
    "LFDMicroButton",
    "PVPMicroButton",
    "CollectionsMicroButton",
    "EJMicroButton",
    "HelpMicroButton",
    "StoreMicroButton",
    "MainMenuMicroButton",
] as const;
const bagsExpanded = "MainMenuBarManager.OnExpandChanged";
const editModeEvents = ["EditMode.Enter", "EditMode.Exit"] as const;

function railHost(kind: StockButtonRailKind) {
    return readNativeSkinRegion("Frame", kind === "bags" ? "BagsBar" : "MicroMenu") as RailHost | undefined;
}

export function readStockRailHost(this: void, kind: StockButtonRailKind): Frame | undefined {
    return railHost(kind);
}

/** Resolve a single button even when its native rail has collapsed it. */
export function readStockRailButton(this: void, kind: StockButtonRailKind, name: string): Button | undefined {
    if (isEditingStockLayout()) return;
    const host = railHost(kind);
    if (host === undefined) return;
    const button = readNativeSkinRegion("Button", name);
    if (button === undefined) return;
    const parent = reveal(button.GetParent());
    if (parent === host) return button;
    if (kind === "bags") {
        const cluster = readNativeSkinRegion("Frame", "BagSlotCluster");
        if (cluster !== undefined && parent === cluster && reveal(cluster.GetParent()) === host) return button;
    }
}

function isEditingStockLayout() {
    const manager = readNativeSkinRegion("Frame", "EditModeManagerFrame") as RailEditMode | undefined;
    return (
        manager !== undefined &&
        typeof reveal(manager.IsEditModeActive) === "function" &&
        reveal(manager.IsEditModeActive?.()) === true
    );
}

/** Read the anchored corner of a stock rail in UIParent units. */
export function readStockRailOrigin(this: void, rail: StockButtonRail) {
    if (!canAccessRegion(rail.host) || !canAccessRegion(rail.parent)) return;
    const [rawLeft, rawBottom, rawWidth, rawHeight] = rail.host.GetRect();
    const left = reveal(rawLeft);
    const bottom = reveal(rawBottom);
    const width = reveal(rawWidth);
    const height = reveal(rawHeight);
    const hostScale = readFrameScale(rail.host);
    const parentScale = readFrameScale(rail.parent);
    const screenWidth = readFrameWidth(rail.parent);
    const screenHeight = readFrameHeight(rail.parent);
    if (
        left === undefined ||
        bottom === undefined ||
        width === undefined ||
        height === undefined ||
        hostScale === undefined ||
        hostScale <= 0 ||
        parentScale === undefined ||
        parentScale <= 0 ||
        screenWidth === undefined ||
        screenHeight === undefined
    )
        return;
    const top = rail.corner === "TOPLEFT" || rail.corner === "TOPRIGHT";
    const right = rail.corner === "TOPRIGHT" || rail.corner === "BOTTOMRIGHT";
    const scale = hostScale / parentScale;
    return {
        point: rail.corner,
        x: (left + (right ? width : 0)) * scale - (right ? screenWidth : 0),
        y: (bottom + (top ? height : 0)) * scale - (top ? screenHeight : 0),
    };
}

/** Snapshot the usable native buttons, including Blizzard's direction and visibility. */
export function readStockButtonRail(this: void, kind: StockButtonRailKind): StockButtonRail | undefined {
    if (isEditingStockLayout()) return;
    const host = railHost(kind);
    const parent = readNativeSkinRegion("Frame", "UIParent");
    if (host === undefined || parent === undefined) return;
    const container = kind === "micro" ? readNativeSkinRegion("Frame", "MicroMenuContainer") : undefined;
    if (kind === "micro" && (container === undefined || reveal(host.GetParent()) !== container)) return;
    const vertical = reveal(rawField(host, "isHorizontal")) === false;
    const reversed =
        kind === "bags"
            ? vertical
                ? reveal(host.IsDirectionUp?.()) === true
                : reveal(host.IsDirectionLeft?.()) === true
            : vertical
              ? reveal(rawField(host, "layoutFramesGoingUp")) === true
              : reveal(rawField(host, "layoutFramesGoingRight")) === false;
    const point = readNativeAnchor(host, 1)?.point;
    const top = point === "TOP" || point === "TOPLEFT" || point === "TOPRIGHT";
    const left = point === "LEFT" || point === "TOPLEFT" || point === "BOTTOMLEFT";
    const corner = top ? (left ? "TOPLEFT" : "TOPRIGHT") : left ? "BOTTOMLEFT" : "BOTTOMRIGHT";
    const names = kind === "bags" ? bagButtons : microButtons;
    const cluster = kind === "bags" ? readNativeSkinRegion("Frame", "BagSlotCluster") : undefined;
    const railCluster = cluster !== undefined && reveal(cluster.GetParent()) === host ? cluster : undefined;
    const buttons = ownedArray<StockRailButton>();
    for (let cursor = 0; cursor < names.length; cursor++) {
        const index = reversed ? names.length - 1 - cursor : cursor;
        const id = names[index];
        const button = readNativeSkinRegion("Button", id);
        if (button === undefined || readFrameShown(button) !== true) continue;
        const owner = reveal(button.GetParent());
        if (owner !== host && (railCluster === undefined || owner !== railCluster)) continue;
        buttons.push({ id, button });
    }
    if (buttons.length === 0) return;
    return { host, parent, layoutContainer: container, vertical, reversed, corner, buttons };
}

/** Observe Blizzard's layout and state writes without replacing its scripts. */
export function observeStockButtonRail(
    this: void,
    kind: StockButtonRailKind,
    scope: RuntimeScope,
    changed: (this: void) => void,
    artwork?: (this: void, button?: Button) => void,
): Result<boolean> {
    const host = railHost(kind);
    if (host === undefined) return ok(false);
    const shown = hookScript(host, "OnShow", changed, scope);
    if (!shown.ok) return shown;
    const hidden = hookScript(host, "OnHide", changed, scope);
    if (!hidden.ok) return hidden;
    if (typeof reveal(host.Layout) === "function") {
        const watched = hookSecureMethod(host, "Layout", changed, scope);
        if (!watched.ok) return watched;
    }
    if (kind === "micro" && typeof reveal(host.UpdateScale) === "function") {
        const watched = hookSecureMethod(host, "UpdateScale", changed, scope);
        if (!watched.ok) return watched;
    }
    if (kind === "micro" && typeof reveal(rawField(api, "UpdateMicroButtons")) === "function") {
        const watched = hookSecureFunction(
            "UpdateMicroButtons",
            artwork === undefined ? changed : () => artwork(),
            scope,
        );
        if (!watched.ok) return watched;
    }
    const events = kind === "bags" ? [...editModeEvents, bagsExpanded] : editModeEvents;
    const registered = observeRailEvents(events, scope, changed);
    if (!registered.ok) return registered;
    if (kind === "bags") {
        const watched = observeBagRailChanges(scope, changed, artwork);
        if (!watched.ok) return watched;
    }
    return ok(true);
}

function observeRailEvents(
    events: readonly string[],
    scope: RuntimeScope,
    changed: (this: void) => void,
): Result<void> {
    const registry = reveal(rawField<RailEventRegistry>(api, "EventRegistry"));
    if (
        registry === undefined ||
        typeof reveal(registry.RegisterCallback) !== "function" ||
        typeof reveal(registry.UnregisterCallback) !== "function"
    )
        return ok(undefined);
    const owner = scope.fork();
    for (const event of events as OwnedReadonlyArray<string>) {
        const registered = protect(() => registry.RegisterCallback(event, changed, owner));
        if (!registered.ok) {
            owner.dispose();
            return registered;
        }
        const cleanup = owner.onDispose(() => protect(() => registry.UnregisterCallback(event, owner)));
        if (!cleanup.ok) {
            protect(() => registry.UnregisterCallback(event, owner));
            owner.dispose();
            return cleanup;
        }
    }
    return ok(undefined);
}

function observeBagRailChanges(
    scope: RuntimeScope,
    changed: (this: void) => void,
    artwork?: (this: void, button?: Button) => void,
): Result<void> {
    for (const id of bagButtons) {
        const button = readNativeSkinRegion("Button", id) as BagRailButton | undefined;
        if (button === undefined || typeof reveal(button.UpdateTextures) !== "function") continue;
        const watched = hookSecureMethod(
            button,
            "UpdateTextures",
            artwork === undefined ? changed : () => artwork(button),
            scope,
        );
        if (!watched.ok) return watched;
    }
    return ok(undefined);
}

/** Skip a glyph repaint only when the enabled state and all native face alphas are readable. */
export function stockRailGlyphState(this: void, button: Button): "disabled" | "selected" | "normal" | undefined {
    if (!canAccessRegion(button)) return;
    const enabled = reveal(button.IsEnabled());
    const state = reveal(button.GetButtonState());
    if (
        enabled === undefined ||
        state === undefined ||
        visibleFace(asTexture(button.GetNormalTexture())) ||
        visibleFace(asTexture(button.GetPushedTexture())) ||
        visibleFace(asTexture(button.GetDisabledTexture()))
    )
        return;
    return !enabled ? "disabled" : state === "PUSHED" ? "selected" : "normal";
}

function visibleFace(face: ReturnType<typeof asTexture>) {
    return face !== undefined && (!canAccessRegion(face) || reveal(face.GetAlpha()) !== 0);
}

/** The micro button remains pushed while its native panel is open. */
export function isStockRailButtonSelected(this: void, button: Button): boolean {
    return canAccessRegion(button) && reveal(button.GetButtonState()) === "PUSHED";
}

/** Recompute the native footprint after the geometry lease has restored the stock sizes. */
export function relayoutStockButtonRail(this: void, rail: StockButtonRail): Result<void> {
    if (isCombatLocked() || !canAccessRegion(rail.host)) return ok(undefined);
    const container = rail.layoutContainer;
    if (container !== undefined && reveal(rail.host.GetParent()) !== container) return ok(undefined);
    const layout = (container ?? rail.host) as RailHost;
    if (!canAccessRegion(layout) || typeof reveal(layout.Layout) !== "function") return ok(undefined);
    return protect(() => layout.Layout());
}

/** Fit the existing bag art in its new slot, preserving item, hover and drag behavior. */
export function fitStockBagRailArt(this: void, button: Button, skin: NativeWindowSkin): Result<void> {
    if (!canAccessRegion(button)) return ok(undefined);
    const width = readFrameWidth(button);
    const height = readFrameHeight(button);
    if (width === undefined || height === undefined || width <= 4 || height <= 4) return ok(undefined);
    const icon = readNativeSkinRegion("Texture", "icon", button);
    if (icon !== undefined) {
        const placed = skin.place(icon, {
            width: width - 4,
            height: height - 4,
            anchor: { point: "CENTER", target: button, relative: "CENTER", x: 0, y: 0 },
        });
        if (!placed.ok) return placed;
    }
    for (const texture of [
        asTexture(button.GetNormalTexture()) ?? false,
        asTexture(button.GetPushedTexture()) ?? false,
    ] as const) {
        if (texture === false) continue;
        if (texture === icon) continue;
        const placed = skin.place(texture, { width, height });
        if (!placed.ok) return placed;
    }
    return ok(undefined);
}
