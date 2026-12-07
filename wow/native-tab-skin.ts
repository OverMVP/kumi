import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { RGB } from "../utils";
import { asTexture, canAccessRegion, canWriteRegion, readFrameShown } from "./frame-access";
import type { Button, FontString, Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { hookScript, hookSecureFunction, hookSecureMethod } from "./native-hooks";
import { readNativeAnchor } from "./native-placement";
import { inspectNativeRegionChildOf, visitNativeTextureLayers } from "./native-window-art";
import { inspectNativeSkinRegion, readNativeSkinRegion, type NativeSkinSurface, type NativeSkinText, type NativeWindowSkin } from "./native-window-skin";
import { protect } from "./protect";

interface SystemTab extends Button {
    IsSelected(this: SystemTab): boolean;
}

interface TabSystem extends Frame {
    GetTabButton(this: TabSystem, id: number): SystemTab | undefined;
    AddTab(this: TabSystem, text: string, icon?: number): number;
    SetTabVisuallySelected(this: TabSystem, id: number): void;
    SetTabEnabled(this: TabSystem, id: number, enabled: boolean, reason?: string): void;
    SetTabShown(this: TabSystem, id: number, shown: boolean): void;
}

export interface NativeTabAppearance {
    readonly surface: NativeSkinSurface;
    readonly label: NativeSkinText;
}

export interface NativeTabStyles {
    readonly active: NativeTabAppearance;
    readonly inactive: NativeTabAppearance;
    readonly disabled: NativeTabAppearance;
    /** Clear the vertical offset of a label already anchored center-to-center on its tab. */
    readonly centerLabelVertically?: true;
}

const tabFaces = [
    "Left", "Middle", "Right", "LeftActive", "MiddleActive", "RightActive",
    "LeftDisabled", "MiddleDisabled", "RightDisabled", "SquareBackground", "SquareBackgroundActive", "SquareBackgroundActiveGlow",
] as const;
const stockTabFaces = [...tabFaces, "LeftHighlight", "MiddleHighlight", "RightHighlight", "SelectedHighlight.Highlight"] as const;
const systemChanges = ["AddTab", "SetTabVisuallySelected", "SetTabEnabled", "SetTabShown"] as const;
const panelChanges = ["PanelTemplates_SetTab", "PanelTemplates_UpdateTabs"] as const;
const sideTabAccent = ["SelectedTexture", "HighlightTexture", "TabGlow"] as const;
const checkTabLayers = ["BACKGROUND", "BORDER", "ARTWORK", "OVERLAY", "HIGHLIGHT"] as const;
const modeTabFaces = ["Background", "Icon", ...sideTabAccent] as const;

export interface NativeModeTab {
    readonly frame: Frame;
    readonly label: string;
    readonly selected: boolean;
}

/** Read the visible entries of a native mode strip in their original order. */
export function readNativeModeTabs(this: void, strip: Frame): Result<OwnedReadonlyArray<NativeModeTab> | undefined> {
    return protect(() => {
        if (!canAccessRegion(strip)) return;
        const collection = reveal(rawField(strip, "Tabs"));
        if (typeof collection !== "object" || collection === null) return;
        const tabs = ownedArray<NativeModeTab>();
        for (let index = 1; ; index++) {
            const tab = reveal(rawField<Frame>(collection, index));
            if (tab === undefined) return tabs;
            if (!canAccessRegion(tab)) return;
            const shown = readFrameShown(tab);
            if (shown === undefined) return;
            if (!shown) continue;
            const selection = readNativeSkinRegion("Texture", "SelectedTexture", tab);
            if (selection === undefined) return;
            const selected = readFrameShown(selection);
            const label = reveal(rawField(tab, "tooltipText"));
            if (typeof label !== "string" || label === "" || selected === undefined) return;
            tabs.push({ frame: tab, label, selected });
        }
    });
}

/** Replace an icon mode tab's face with a label while preserving the original hit target. */
export function paintNativeModeTab(this: void, tab: NativeModeTab, skin: NativeWindowSkin, styles: NativeTabStyles,
    hover?: NativeSkinSurface): Result<boolean> {
    if (!canWriteRegion(tab.frame)) return ok(false);
    const style = tab.selected ? styles.active : styles.inactive;
    const surface = !tab.selected && hover !== undefined && typeof reveal(tab.frame.IsMouseMotionFocus) === "function"
        && reveal(tab.frame.IsMouseMotionFocus()) === true ? hover : style.surface;
    const face = skin.panel(tab.frame, surface);
    if (!face.ok || !face.value) return face;
    const caption = skin.caption(tab.frame, tab.label, style.label);
    if (!caption.ok || !caption.value) return caption;
    for (const key of modeTabFaces) {
        const art = readNativeSkinRegion("Texture", key, tab.frame);
        if (art === undefined) continue;
        const faded = skin.fade(art);
        if (!faded.ok) return faded;
    }
    return ok(true);
}

function paintTab(tab: Button, selected: boolean, skin: NativeWindowSkin, styles: NativeTabStyles, globalName?: string): Failure | undefined {
    if (!canWriteRegion(tab) || reveal(tab.IsShown()) !== true) return;
    const enabled = reveal(tab.IsEnabled());
    if (enabled === undefined) return;
    const style = selected ? styles.active : enabled ? styles.inactive : styles.disabled;
    const panel = skin.panel(tab, style.surface);
    if (!panel.ok) return panel;
    if (!panel.value) return;

    for (const key of tabFaces) {
        const art = readNativeSkinRegion("Texture", key, tab)
            ?? (globalName === undefined ? undefined : readNativeSkinRegion("Texture", globalName + key));
        if (art === undefined) continue;
        const faded = skin.fade(art);
        if (!faded.ok) return faded;
    }
    const label = readNativeSkinRegion("FontString", "Text", tab) ?? reveal(tab.GetFontString()) as FontString | undefined;
    if (canAccessRegion(label)) {
        const painted = skin.text(label, style.label);
        if (!painted.ok) return painted;
        if (styles.centerLabelVertically === true) {
            const anchor = readNativeAnchor(label, 1);
            if (anchor?.point === "CENTER" && anchor.target === tab && anchor.relative === "CENTER") {
                const placed = skin.place(label, { existingAnchor: { point: "CENTER", target: tab, relative: "CENTER", x: anchor.x, y: 0 } });
                if (!placed.ok) return placed;
            }
        }
    }
}

function visitSystemTabs(frame: Frame, visit: (this: void, tab: SystemTab) => Failure | undefined): Result<void> {
    const visited = protect(() => {
        if (!canAccessRegion(frame)) return;
        const system = frame as TabSystem;
        if (typeof reveal(system.GetTabButton) !== "function") return;
        let id = 1;
        while (true) {
            const tab = reveal(system.GetTabButton(id));
            if (tab === undefined) return;
            id++;
            if (!canAccessRegion(tab)) continue;
            const failure = visit(tab);
            if (failure !== undefined) return failure;
        }
    });
    return visited.ok ? visited.value ?? ok(undefined) : visited;
}

/** Paint Blizzard's pooled TabSystem buttons using their public selection state. */
export function paintNativeTabSystem(this: void, frame: Frame, skin: NativeWindowSkin, styles: NativeTabStyles): Result<void> {
    return visitSystemTabs(frame, tab => {
        if (typeof reveal(tab.IsSelected) !== "function") return;
        const selected = reveal(tab.IsSelected());
        if (typeof selected === "boolean") return paintTab(tab, selected, skin, styles);
    });
}

function shadeStockTab(tab: Button, skin: NativeWindowSkin, normal: RGB, active: RGB): Failure | undefined {
    for (const key of stockTabFaces) {
        const art = readNativeSkinRegion("Texture", key, tab);
        if (art === undefined) continue;
        const color = key.includes("Active") || key === "SelectedHighlight.Highlight" ? active : normal;
        const tinted = skin.tint(art, color, true);
        if (!tinted.ok) return tinted;
    }
}

/** Shade the native tab faces without replacing their icons, text or anchors. */
export function shadeNativeTabSystem(this: void, frame: Frame, skin: NativeWindowSkin, normal: RGB, active: RGB): Result<void> {
    return visitSystemTabs(frame, tab => shadeStockTab(tab, skin, normal, active));
}

/** Shade explicitly named PanelTabButtonTemplate children, including tabs exposed only as globals. */
export function shadeNativePanelTabs(this: void, root: Frame, names: readonly string[], skin: NativeWindowSkin, normal: RGB, active: RGB): Result<void> {
    for (const name of names as OwnedReadonlyArray<string>) {
        const tab = readNativeSkinRegion("Button", name, root) ?? readNativeSkinRegion("Button", name);
        if (tab === undefined || inspectNativeRegionChildOf(tab, root) !== true) continue;
        const failure = shadeStockTab(tab, skin, normal, active);
        if (failure !== undefined) return failure;
    }
    return ok(undefined);
}

/** Recolor named check-button tabs and leave their native icon, overlay and state changes in place. */
export function shadeNativeCheckTabs(this: void, root: Frame, names: readonly string[], skin: NativeWindowSkin,
    normal: RGB, active: RGB, hovered: RGB): Result<void> {
    const painted = protect(() => {
        for (const name of names as OwnedReadonlyArray<string>) {
            const tab = readNativeSkinRegion("CheckButton", name, root);
            if (tab === undefined) continue;
            const icon = inspectNativeSkinRegion("Texture", "Icon", tab);
            const overlay = inspectNativeSkinRegion("Texture", "IconOverlay", tab);
            if (!icon.ok || icon.value === undefined || !overlay.ok) continue;
            const hover = asTexture(tab.GetHighlightTexture()) ?? readNativeSkinRegion("Texture", "HighlightTexture", tab);
            const activeFaces = [
                asTexture(tab.GetCheckedTexture()) ?? false, asTexture(tab.GetDisabledCheckedTexture()) ?? false,
                readNativeSkinRegion("Texture", "SelectedTexture", tab) ?? false,
                readNativeSkinRegion("Texture", "TabGlow", tab) ?? false,
            ];
            const art = visitNativeTextureLayers(tab, checkTabLayers, texture => {
                if (texture === icon.value || texture === overlay.value || reveal(texture.IsObjectType("MaskTexture")) !== false) return;
                let color = normal;
                if (activeFaces.includes(texture)) color = active;
                else if (texture === hover) color = hovered;
                const tint = skin.tint(texture, color, true);
                if (!tint.ok) return tint;
            });
            if (!art.ok) return art;
        }
        return ok(undefined);
    });
    return painted.ok ? painted.value : painted;
}

/** Paint named legacy panel tabs, including the selected tab that Blizzard disables. */
export function paintNativePanelTabs(this: void, frame: Frame, names: readonly string[], skin: NativeWindowSkin,
    styles: NativeTabStyles): Result<void> {
    const painted = protect(() => {
        if (!canAccessRegion(frame)) return;
        const getSelected = reveal(rawField<(this: void, panel: Frame) => unknown>(api, "PanelTemplates_GetSelectedTab"));
        if (typeof getSelected !== "function") return;
        const selected = reveal(getSelected(frame));
        if (typeof selected !== "number") return;
        const panelTabs = reveal(rawField(frame, "Tabs"));
        const selectedButton = reveal(rawField<Button>(panelTabs, selected));
        for (const name of names as OwnedReadonlyArray<string>) {
            const tab = readNativeSkinRegion("Button", name);
            if (tab === undefined) continue;
            const id = selectedButton === undefined ? reveal(tab.GetID()) : selected;
            if (typeof id !== "number") continue;
            const active = selectedButton === undefined ? id === selected : tab === selectedButton;
            const failure = paintTab(tab, active, skin, styles, name);
            if (failure !== undefined) return failure;
        }
    });
    return painted.ok ? painted.value ?? ok(undefined) : painted;
}

function tintSideTab(tab: Frame, skin: NativeWindowSkin, styles: NativeTabStyles, flat: boolean): Failure | undefined {
    if (!canAccessRegion(tab)) return;
    const background = readNativeSkinRegion("Texture", "Background", tab);
    if (background !== undefined) {
        const face = flat ? skin.panel(tab, styles.inactive.surface) : ok(false);
        if (!face.ok) return face;
        const result = face.value ? skin.fade(background) : skin.tint(background, styles.inactive.surface.border);
        if (!result.ok) return result;
    }
    for (const key of sideTabAccent) {
        const art = readNativeSkinRegion("Texture", key, tab);
        if (art === undefined) continue;
        const result = skin.tint(art, styles.active.surface.border);
        if (!result.ok) return result;
    }
}

/** Recolor stock side tabs while leaving their icons, check state and anchors in place. */
export function paintNativeSideTabs(this: void, strip: Frame, skin: NativeWindowSkin, styles: NativeTabStyles,
    collection = "Tabs", extra?: string, flat = false): Result<void> {
    if (!canAccessRegion(strip)) return ok(undefined);
    if (extra !== undefined) {
        const tab = readNativeSkinRegion("Frame", extra, strip);
        const failure = tab === undefined ? undefined : tintSideTab(tab, skin, styles, flat);
        if (failure !== undefined) return failure;
    }
    const tabs = reveal(rawField(strip, collection));
    if (typeof tabs !== "object" || tabs === null) return ok(undefined);
    let index = 1;
    while (true) {
        const tab = reveal(rawField<Frame>(tabs, index));
        if (tab === undefined) return ok(undefined);
        index++;
        const failure = tintSideTab(tab, skin, styles, flat);
        if (failure !== undefined) return failure;
    }
}

/** Observe selection, availability and pool changes without setting native tab state. */
export function observeNativeTabSystem(this: void, frame: Frame, scope: RuntimeScope,
    refresh: (this: void) => void): Result<boolean> {
    if (!canWriteRegion(frame)) return ok(false);
    const system = frame as TabSystem;
    if (typeof reveal(system.GetTabButton) !== "function") return ok(false);
    const owner = scope.fork();
    for (const method of systemChanges) {
        if (typeof reveal(system[method]) !== "function") continue;
        const changed = hookSecureMethod(system, method, refresh, owner);
        if (!changed.ok) { owner.dispose(); return changed; }
    }
    const shown = hookScript(frame, "OnShow", refresh, owner);
    if (!shown.ok) { owner.dispose(); return shown; }
    return ok(true);
}

export function observeNativePanelTabs(this: void, frame: Frame, scope: RuntimeScope,
    refresh: (this: void) => void): Result<void> {
    const owner = scope.fork();
    for (const name of panelChanges) {
        if (typeof reveal(rawField(api, name)) !== "function") continue;
        const changed = hookSecureFunction(name, candidate => {
            if (reveal(candidate) === frame) refresh();
        }, owner);
        if (!changed.ok) { owner.dispose(); return changed; }
    }
    return ok(undefined);
}
