import { ownedMap } from "../src/owned-collections";
import { ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { RGB } from "../utils";
import type { BagWindowLease } from "./bag-window";
import { asTexture, canAccessRegion, isCombatLocked, readFrameHeight, readFrameScale, readFrameWidth } from "./frame-access";
import type { Button, Frame, Texture } from "./frames";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { api, reveal } from "./native";
import { visitNativeFramePool } from "./native-frame-pool";
import { hookSecureMethod } from "./native-hooks";
import { attachPixelPanel } from "./pixel-panel";
import { protect } from "./protect";
import { finishProtectedRestore } from "./protected-layout";

interface BagButton extends Button {
    UpdateTextures?(this: BagButton): void;
}

interface BagBar extends Frame {
    UpdateDividers?(this: BagBar): void;
}

const dividerPools = ["HorizontalDividersPool", "VerticalDividersPool"] as const;

interface Panel {
    readonly paint: ReturnType<typeof attachPixelPanel>;
    width: number;
    height: number;
    scale: number;
}

export interface BagBarAppearance extends BagWindowLease {
    refresh(this: void): Result<void>;
}

const bagPaint = weakKeys({});

const buttonNames = [
    "MainMenuBarBackpackButton",
    "CharacterBag0Slot", "CharacterBag1Slot", "CharacterBag2Slot", "CharacterBag3Slot",
    "CharacterReagentBag0Slot", "KeyRingButton",
] as const;

/** Replace decorative bag-bar paint while leaving Blizzard's buttons and layouts in place. */
export function attachStockBagBar(this: void, scope: RuntimeScope, fill: RGB, border: RGB,
    alpha?: { readonly opacity: number; readonly borderOpacity: number; readonly framelessIcons?: true }): Result<BagBarAppearance | undefined> {
    if (isCombatLocked() || !scope.isActive()) return ok(undefined);
    const bar = reveal(rawField<BagBar>(api, "BagsBar"));
    const backpack = reveal(rawField<BagButton>(api, "MainMenuBarBackpackButton"));
    if (!canAccessRegion(backpack)) return ok(undefined);

    const alphas = ownedMap<Texture, number>();
    const panels = ownedMap<Button, Panel>();
    let active = true;
    let cancelHook: (() => void) | undefined;
    let cancelDividerHook: (() => void) | undefined;
    let detach: (() => void) | undefined;

    function fade(this: void, texture: Texture | undefined) {
        if (!canAccessRegion(texture)) return;
        const alpha = reveal(texture.GetAlpha());
        if (typeof alpha !== "number" || alpha === 0) return;
        alphas.set(texture, alpha);
        texture.SetAlpha(0);
    }

    function fadeAtlas(this: void, host: Frame, keep?: (this: void, texture: Texture) => boolean) {
        for (const raw of [...host.GetRegions()]) {
            const texture = asTexture(raw);
            if (texture === undefined || keep?.(texture) === true) continue;
            const atlas = reveal(texture.GetAtlas());
            if (typeof atlas !== "string") continue;
            const name = atlas.toLowerCase();
            if (name.includes("iconframe") || name.includes("actionbar-frame")) fade(texture);
        }
    }

    function fadeDividers(this: void): Result<void> {
        if (!active || isCombatLocked() || !canAccessRegion(bar) || alpha?.framelessIcons !== true) return ok(undefined);
        for (const key of dividerPools) {
            const faded = visitNativeFramePool(reveal(rawField(bar, key)), divider => {
                for (const region of [...divider.GetRegions()]) fade(asTexture(region));
            });
            if (!faded.ok) return faded;
        }
        return ok(undefined);
    }

    function paint(this: void, button: BagButton, name: string) {
        const normal = asTexture(button.GetNormalTexture());
        const icon = asTexture(rawField<Texture>(button, "icon")) ?? asTexture(rawField<Texture>(api, name + "IconTexture"));
        const keyring = name === "KeyRingButton";
        const iconAsset: unknown = reveal(icon?.GetTexture());
        const hasIcon = iconAsset !== undefined && iconAsset !== 0 && iconAsset !== "";
        const normalIsIcon = keyring || reveal(normal?.GetAtlas()) === "bag-main";
        const highlight = asTexture(button.GetHighlightTexture());
        const pushed = asTexture(button.GetPushedTexture());
        const slotHighlight = asTexture(rawField<Texture>(button, "SlotHighlightTexture"));
        const keybindHighlight = asTexture(rawField<Texture>(button, "QuickKeybindHighlightTexture"));
        if (!normalIsIcon && hasIcon && normal !== icon) fade(normal);
        if (alpha?.framelessIcons === true && hasIcon) {
            const normalAtlas = reveal(normal?.GetAtlas());
            const pressedAtlas = reveal(pushed?.GetAtlas());
            if (normal !== icon && typeof normalAtlas === "string" && normalAtlas.toLowerCase().includes("iconframe")) fade(normal);
            if (pushed !== icon && typeof pressedAtlas === "string" && pressedAtlas.toLowerCase().includes("iconframe")) fade(pushed);
        }
        fade(asTexture(rawField<Texture>(button, "IconBorder")));
        fadeAtlas(button, texture => texture === icon || texture === highlight || texture === pushed
            || texture === slotHighlight || texture === keybindHighlight || normalIsIcon && texture === normal);
        if (keyring) {
            const nineSlice = reveal(rawField<Frame>(button, "NineSlice"));
            if (canAccessRegion(nineSlice)) {
                for (const raw of [...nineSlice.GetRegions()]) fade(asTexture(raw));
            }
        }
        if (alpha?.framelessIcons === true && hasIcon) {
            const panel = panels.get(button);
            if (panel !== undefined && panel.width > 0) {
                panel.paint.hide();
                panel.width = 0;
            }
            return;
        }

        const width = readFrameWidth(button);
        const height = readFrameHeight(button);
        const scale = readFrameScale(button);
        if (width === undefined || height === undefined || scale === undefined || width <= 0 || height <= 0 || scale <= 0) return;
        let panel = panels.get(button);
        if (panel === undefined) {
            let paint = rawField<Panel["paint"]>(bagPaint, button);
            if (paint === undefined) {
                paint = attachPixelPanel(button);
                setRawField(bagPaint, button, paint);
            }
            panel = { paint, width: 0, height: 0, scale: 0 };
            panels.set(button, panel);
        }
        if (panel.width === width && panel.height === height && panel.scale === scale) return;
        panel.paint.apply({ width, height, fill, border, opacity: alpha?.opacity ?? 0.88, borderOpacity: alpha?.borderOpacity ?? 0.9 });
        panel.width = width;
        panel.height = height;
        panel.scale = scale;
    }

    function refresh(this: void): Result<void> {
        if (!active || isCombatLocked()) return ok(undefined);
        const painted = protect(() => {
            if (canAccessRegion(bar)) fadeAtlas(bar);
            for (const name of buttonNames) {
                const button = reveal(rawField<BagButton>(api, name));
                if (canAccessRegion(button)) paint(button, name);
            }
        });
        return painted.ok ? fadeDividers() : painted;
    }

    function restore(this: void): Result<boolean> {
        if (isCombatLocked()) return ok(false);
        active = false;
        cancelHook?.();
        cancelHook = undefined;
        cancelDividerHook?.();
        cancelDividerHook = undefined;
        const restored = protect(() => {
            for (const [button, panel] of panels) {
                if (canAccessRegion(button)) panel.paint.hide();
            }
            for (const [texture, alpha] of alphas) {
                if (canAccessRegion(texture) && reveal(texture.GetAlpha()) === 0) texture.SetAlpha(alpha);
            }
        });
        if (!restored.ok) return restored;
        panels.clear();
        alphas.clear();
        detach?.();
        detach = undefined;
        return ok(true);
    }

    const lifetime = scope.onDispose(() => finishProtectedRestore(restore));
    if (!lifetime.ok) return lifetime;
    detach = lifetime.value;
    const painted = refresh();
    if (!painted.ok) {
        finishProtectedRestore(restore);
        return painted;
    }

    const keyring = reveal(rawField<BagButton>(api, "KeyRingButton"));
    if (canAccessRegion(keyring) && typeof reveal(keyring.UpdateTextures) === "function") {
        const hook = hookSecureMethod(keyring, "UpdateTextures", () => refresh(), scope);
        if (hook.ok) cancelHook = hook.value;
    }
    if (alpha?.framelessIcons === true && canAccessRegion(bar) && typeof reveal(bar.UpdateDividers) === "function") {
        const hook = hookSecureMethod(bar, "UpdateDividers", fadeDividers, scope);
        if (hook.ok) cancelDividerHook = hook.value;
    }
    return ok({ refresh, restore });
}
