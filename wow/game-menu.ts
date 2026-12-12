import { ownedSet } from "../src/owned-collections";
import { ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { canAccessRegion, canWriteRegion, isCombatLocked, readFrameHeight, readFrameScale } from "./frame-access";
import type { Button, Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { visitNativeFramePool } from "./native-frame-pool";
import { hookSecureMethod } from "./native-hooks";
import type { NativeButtonChromeStyle } from "./native-button-chrome";
import { readNativeSkinRegion, type NativeSkinSurface, type NativeSkinText, type NativeWindowSkin } from "./native-window-skin";
import { protect } from "./protect";

interface GameMenu extends Frame {
    InitButtons(this: GameMenu): void;
    Layout(this: GameMenu): void;
    FocusGamepad(this: GameMenu): void;
    UnfocusGamepad(this: GameMenu): void;
    CloseMenu(this: GameMenu): void;
}

interface ThreeSliceButton extends Button {
    UpdateButton(this: ThreeSliceButton, state?: string): void;
}

const layoutMethods = ["InitButtons", "Layout", "FocusGamepad", "UnfocusGamepad"] as const;

/** Visit the stock Game Menu's active buttons. Other addons' children are outside the native pool. */
export function visitGameMenuButtons(this: void, frame: Frame, visit: (this: void, button: Button) => Failure | void): Result<void> {
    const pool = protect(() => canAccessRegion(frame) ? rawField(frame, "buttonPool") : undefined);
    if (!pool.ok) return pool;
    return visitNativeFramePool(pool.value, candidate => {
        if (reveal(candidate.IsObjectType("Button")) === true) return visit(candidate as Button);
    });
}

/** Read the height of a visible stock menu button without changing the pool or the button. */
export function readGameMenuButtonHeight(this: void, frame: Frame): Result<number | undefined> {
    let height: number | undefined;
    const visited = visitGameMenuButtons(frame, button => {
        if (height !== undefined || reveal(button.IsShown()) !== true) return;
        const value = readFrameHeight(button);
        if (value !== undefined && Number.isFinite(value) && value > 0) height = value;
    });
    return visited.ok ? ok(height) : visited;
}

/** Read the space taken below the menu by Blizzard's gamepad binding prompts. */
export function readGameMenuFooterClearance(this: void, menu: Frame): Result<number | undefined> {
    return protect(() => {
        if (!canAccessRegion(menu)) return;
        const footer = readNativeSkinRegion("Frame", "gamepadFooter.inputLegend", menu);
        if (footer === undefined) return 0;
        const visible = reveal(footer.IsVisible());
        if (visible === false) return 0;
        if (visible !== true) return;
        const menuBottom = reveal(menu.GetBottom());
        const footerBottom = reveal(footer.GetBottom());
        const menuScale = readFrameScale(menu);
        const footerScale = readFrameScale(footer);
        if (menuBottom === undefined || footerBottom === undefined || menuScale === undefined || footerScale === undefined || menuScale <= 0) return;
        const clearance = menuBottom - footerBottom * footerScale / menuScale;
        if (Number.isFinite(clearance)) return Math.max(0, clearance);
    });
}

/** Observe stock pool rebuilds and layout after Blizzard has finished applying them. */
export function observeGameMenuLayout(this: void, frame: Frame, scope: RuntimeScope, refresh: (this: void) => void): Result<void> {
    if (!canAccessRegion(frame)) return ok(undefined);
    const menu = frame as GameMenu;
    const owner = scope.fork();
    for (const method of layoutMethods) {
        if (typeof reveal(menu[method]) !== "function") continue;
        const observed = hookSecureMethod(menu, method, refresh, owner);
        if (!observed.ok) {
            owner.dispose();
            return observed;
        }
    }
    return ok(undefined);
}

export interface GameMenuButtonStyles {
    readonly normal: NativeSkinSurface;
    readonly hover?: NativeSkinSurface;
    readonly pressed: NativeSkinSurface;
    readonly disabled: NativeSkinSurface;
    readonly label: NativeSkinText;
    readonly disabledLabel: NativeSkinText;
}

export type PaintGameMenuButtons = (this: void, frame: Frame, skin: NativeWindowSkin, styles: GameMenuButtonStyles) => Result<void>;

/** Paint the menu's three-slice faces and preserve native button interaction. */
export function createGameMenuButtonPaint(this: void, scope: RuntimeScope, refresh: (this: void) => void): PaintGameMenuButtons {
    const observed = ownedSet<Button>();
    const pushed = ownedSet<Button>();
    const chromeOptions = { label: true } as const;
    let previous: GameMenuButtonStyles | undefined;
    let chrome: NativeButtonChromeStyle | undefined;

    function hoverChrome(styles: GameMenuButtonStyles) {
        if (styles !== previous) {
            previous = styles;
            const hover = styles.hover;
            chrome = hover === undefined ? undefined : {
                normal: styles.normal, pressed: styles.pressed, selected: hover, disabled: styles.disabled,
                highlight: hover.border, label: styles.label, disabledLabel: styles.disabledLabel,
            };
        }
        return chrome;
    }

    return (frame, skin, styles) => visitGameMenuButtons(frame, control => {
        if (!canWriteRegion(control) || reveal(control.IsShown()) !== true) return;
        const interactive = hoverChrome(styles);
        if (interactive !== undefined) {
            // Blizzard rewrites OnEnter and OnLeave when it reacquires a pooled button.
            const styled = skin.control(control, interactive, chromeOptions);
            if (!styled.ok) return styled;
            if (styled.value) return;
        }
        const button = control as ThreeSliceButton;
        if (typeof reveal(button.UpdateButton) === "function" && !observed.has(button)) {
            const watched = hookSecureMethod(button, "UpdateButton", (_, state) => {
                const next = reveal(state);
                if (next === "PUSHED") pushed.add(button);
                else pushed.delete(button);
                refresh();
            }, scope);
            if (!watched.ok) return watched;
            observed.add(button);
        }
        const enabled = reveal(control.IsEnabled());
        const state = reveal(control.GetButtonState());
        if (enabled === undefined || state === undefined) return;
        const disabled = enabled === false || state === "DISABLED";
        const surface = disabled ? styles.disabled : pushed.has(button) || state === "PUSHED" ? styles.pressed : styles.normal;
        const face = skin.button(control, surface, disabled ? styles.disabledLabel : styles.label);
        if (!face.ok) return face;
        if (!face.value) return;
        if (!observed.has(button)) return;
        const left = readNativeSkinRegion("Texture", "Left", control);
        const center = readNativeSkinRegion("Texture", "Center", control);
        const right = readNativeSkinRegion("Texture", "Right", control);
        if (left === undefined || center === undefined || right === undefined) return;
        const fadedLeft = skin.fade(left);
        if (!fadedLeft.ok) return fadedLeft;
        const fadedCenter = skin.fade(center);
        if (!fadedCenter.ok) return fadedCenter;
        const fadedRight = skin.fade(right);
        if (!fadedRight.ok) return fadedRight;
    });
}

/** Run the Game Menu's native Return to Game action when the menu is writable. */
export function closeGameMenu(this: void, frame: Frame): Result<boolean> {
    return protect(() => {
        if (!canWriteRegion(frame) || reveal(frame.IsVisible()) !== true) return false;
        const menu = frame as GameMenu;
        if (typeof reveal(menu.CloseMenu) === "function") menu.CloseMenu();
        else {
            // HideUIPanel can also reposition other panels.
            if (isCombatLocked()) return false;
            const hide = reveal(rawField<(this: void, panel: Frame) => void>(api, "HideUIPanel"));
            if (typeof hide !== "function") return false;
            hide(frame);
        }
        return reveal(frame.IsVisible()) === false;
    });
}
