import { createRuntime } from "../../src/runtime";
import { ok } from "../../src/result";
import type { Button, Frame } from "../../wow/frames";
import type { NativeButtonChromeStyle } from "../../wow/native-button-chrome";
import { createNativeGameMenuLayout, markGameMenuDecoration } from "../../wow/game-menu-layout";
import {
    closeGameMenu, createGameMenuButtonPaint, observeGameMenuLayout, readGameMenuButtonHeight, readGameMenuFooterClearance,
    visitGameMenuButtons, type GameMenuButtonStyles,
} from "../../wow/game-menu";
import type { NativeSkinSurface, NativeSkinText, NativeWindowSkin } from "../../wow/native-window-skin";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function print(this: void, message: string): void;
declare const TestGameMenu: Frame;
declare const TestLayoutMenu: Frame & { readonly Header: Frame };
declare function gameMenuPosition(this: void, index: number): number;
declare function gameMenuButtonWidth(this: void, index: number): number;
declare function resetStockPosition(this: void): void;
declare function gameMenuIgnoresDecor(this: void): boolean;
declare function setGameMenuCombat(this: void, locked: boolean): void;
declare function rebuildGameMenu(this: void): void;
declare function layoutGameMenu(this: void): void;
declare function menuCloses(this: void): number;
declare function useNativeMenuClose(this: void): void;
declare function nativeMenuCloses(this: void): number;
declare function menuHookCount(this: void): number;
declare function setStockButtonState(this: void, state: string): void;
declare function reuseStockButton(this: void): void;
declare function clickStockButton(this: void): number;
declare function showGamepadFooter(this: void, shown: boolean): void;

loadstring(`
    local locked, closes, installs = false, 0, 0
    local secret = {}
    function issecretvalue(value) return rawequal(value, secret) end
    function InCombatLockdown() return locked end
    function setGameMenuCombat(state) locked = state end
    function menuCloses() return closes end
    function menuHookCount() return installs end

    local function texture()
        return { IsForbidden = function() return false end, IsObjectType = function(_, kind) return kind == "Texture" end }
    end

    local function button(height, forbidden, empty)
        local face = {
            GetHeight = function() return height end,
            IsShown = function() return not empty end,
            IsForbidden = function() return forbidden or false end,
            IsObjectType = function(_, kind) return kind == "Button" or kind == "Frame" end,
            IsProtected = function() return false end,
            GetButtonState = function() return "NORMAL" end,
            IsEnabled = function(self) return self.enabled end,
            UpdateButton = function(self, state) self.enabled = state ~= "DISABLED" end,
            GetHighlightTexture = function(self) return self.Highlight end,
            IsMouseOver = function() return false end,
            HasScript = function() return true end,
            HookScript = function(self, script, action) self.scripts[script] = action end,
            Highlight = texture(), scripts = {},
            enabled = true, Left = texture(), Center = texture(), Right = texture(),
        }
        return face
    end

    local stock = button(32)
    local active = { [stock] = {}, [button(70, true)] = {}, [secret] = {} }
    local pool = {}
    function pool:EnumerateActive() return pairs(active) end

    local footer = {
        IsForbidden = function() return false end,
        IsObjectType = function(_, kind) return kind == "Frame" end,
        IsVisible = function(self) return self.shown end,
        GetEffectiveScale = function() return 2 end,
        GetBottom = function() return 41 end,
        shown = false,
    }
    TestGameMenu = { buttonPool = pool, otherAddonButton = button(100), shown = true, gamepadFooter = { inputLegend = footer } }
    function TestGameMenu:IsVisible() return self.shown end
    function TestGameMenu:IsForbidden() return false end
    function TestGameMenu:IsProtected() return true end
    function TestGameMenu:GetBottom() return 100 end
    function TestGameMenu:GetEffectiveScale() return 1 end
    function TestGameMenu:InitButtons()
        stock = button(36)
        active = { [stock] = {}, [button(2, false, true)] = {} }
    end
    function TestGameMenu:Layout() end
    function TestGameMenu:FocusGamepad() footer.shown = true end
    function TestGameMenu:UnfocusGamepad() footer.shown = false end
    function rebuildGameMenu() TestGameMenu:InitButtons() end
    function layoutGameMenu() TestGameMenu:Layout() end
    function showGamepadFooter(shown)
        if shown then TestGameMenu:FocusGamepad() else TestGameMenu:UnfocusGamepad() end
    end
    function setStockButtonState(state) stock:UpdateButton(state) end
    local stockClicks = 0
    function reuseStockButton()
        stock.scripts.OnEnter = function() end
        stock.scripts.OnLeave = function() end
        stock.scripts.OnClick = function() stockClicks = stockClicks + 1 end
    end
    function clickStockButton()
        stock.scripts.OnClick(stock)
        return stockClicks
    end
    function HideUIPanel(panel) closes = closes + 1; panel.shown = false end
    local nativeCloses = 0
    function useNativeMenuClose()
        TestGameMenu.shown = true
        function TestGameMenu:CloseMenu()
            nativeCloses = nativeCloses + 1
            self.shown = false
        end
    end
    function nativeMenuCloses() return nativeCloses end

    local function layoutFrame(width, height, point, relative, relativePoint, y, isButton)
        local frame = button(height)
        frame.width, frame.height, frame.point, frame.relative, frame.relativePoint, frame.y = width, height, point, relative, relativePoint, y
        function frame:IsObjectType(kind) return kind == "Frame" or isButton == true and kind == "Button" end
        function frame:GetWidth() return self.width end
        function frame:GetHeight() return self.height end
        function frame:GetEffectiveScale() return 1 end
        function frame:SetSize(w, h) self.width, self.height = w, h end
        function frame:GetTop() return 500 + self.y end
        function frame:GetNumPoints() return self.point and 1 or 0 end
        function frame:GetPoint() return self.point, self.relative, self.relativePoint, 0, self.y end
        function frame:ClearAllPoints() self.point = nil end
        function frame:SetPoint(a, b, c, _, d) self.point, self.relative, self.relativePoint, self.y = a, b, c, d end
        return frame
    end
    UIParent = layoutFrame(1920, 1080)
    TestLayoutMenu = layoutFrame(250, 140)
    function TestLayoutMenu:IsProtected() return true end
    TestLayoutMenu.Header = layoutFrame(150, 30, "TOP", TestLayoutMenu, "TOP", 8)
    local first = layoutFrame(200, 30, "TOP", TestLayoutMenu, "TOP", -45, true)
    local last = layoutFrame(200, 30, "TOP", first, "BOTTOM", -83, true)
    first.layoutIndex, last.layoutIndex = 1, 4
    first.topPadding, last.topPadding = 20, 20
    local layoutButtons = { first, last }
    TestLayoutMenu.buttonPool = { EnumerateActive = function() return pairs({ [last] = {}, [first] = {} }) end }
    function gameMenuPosition(index) return layoutButtons[index].y end
    function gameMenuButtonWidth(index) return layoutButtons[index].width end
    function resetStockPosition()
        TestLayoutMenu:SetSize(338, 142)
        first:SetPoint("TOP", TestLayoutMenu, "TOP", 0, -47)
    end
    function gameMenuIgnoresDecor() return TestLayoutMenu.Header.ignoreInLayout == true end

    function hooksecurefunc(frame, key, observer)
        installs = installs + 1
        local original = frame[key]
        frame[key] = function(self, ...) original(self, ...); observer(self, ...) end
    end
    function geterrorhandler() return error end
`)();

function assert(condition: boolean, problem: string) {
    if (!condition) error(problem);
}

const runtime = createRuntime(() => () => {});
const geometryOwner = runtime.scope();
const geometry = createNativeGameMenuLayout(TestLayoutMenu, geometryOwner);
if (!geometry.ok) error(geometry.reason);
const lacquer = { width: 306, header: 56, inset: 12, verticalPadding: 9, gap: 5, button: 36, footer: 54 };
const placed = geometry.value.apply(lacquer);
assert(placed.ok && placed.value && TestLayoutMenu.GetHeight() === 207 && gameMenuPosition(1) === -65
    && gameMenuPosition(2) === -106 && gameMenuButtonWidth(1) === 282, "Retain order, use a 5 px gap and reserve the in-panel footer");
const sections = { ...lacquer, sectionGap: 14 };
const grouped = geometry.value.apply(sections);
assert(grouped.ok && grouped.value && TestLayoutMenu.GetHeight() === 216 && gameMenuPosition(1) === -65
    && gameMenuPosition(2) === -115, "Apply a section gap only between visible buttons, with no leading gap");
const repeated = geometry.value.apply(sections);
assert(repeated.ok && repeated.value && TestLayoutMenu.GetHeight() === 216 && gameMenuPosition(2) === -115,
    "Repeated layout must not grow the section gaps");
markGameMenuDecoration(TestLayoutMenu.Header);
assert(gameMenuIgnoresDecor(), "Exclude the owned decoration from Blizzard layout");
resetStockPosition();
assert(geometry.value.apply(lacquer).ok && gameMenuPosition(1) === -65, "Reapply after Blizzard updates a native anchor");
setGameMenuCombat(true);
const deferredLayout = geometry.value.restore();
assert(deferredLayout.ok && !deferredLayout.value && TestLayoutMenu.GetWidth() === 306, "Keep protected menu geometry during lockdown");
setGameMenuCombat(false);
const restoredLayout = geometry.value.restore();
assert(restoredLayout.ok && restoredLayout.value && TestLayoutMenu.GetWidth() === 250 && TestLayoutMenu.GetHeight() === 142
    && gameMenuPosition(1) === -47 && gameMenuPosition(2) === -83 && gameMenuButtonWidth(1) === 200,
    "Restore native size and the latest anchors");
geometryOwner.dispose();
let buttonCount = 0;
const visit = visitGameMenuButtons(TestGameMenu, () => { buttonCount++; });
assert(visit.ok && buttonCount === 1, "only the readable, active stock button should be visited");
const before = readGameMenuButtonHeight(TestGameMenu);
assert(before.ok && before.value === 32, "first stock button height should be read");

let refreshes = 0;
const owner = runtime.scope();
const observation = observeGameMenuLayout(TestGameMenu, owner, () => { refreshes++; });
assert(observation.ok, "native menu layout hooks should be installed");
rebuildGameMenu();
layoutGameMenu();
showGamepadFooter(true);
const footer = readGameMenuFooterClearance(TestGameMenu);
assert(footer.ok && footer.value === 18, "the shortcut must clear the scaled native footer");
showGamepadFooter(false);
const noFooter = readGameMenuFooterClearance(TestGameMenu);
assert(noFooter.ok && noFooter.value === 0, "hidden gamepad prompts must not add space");
assert(refreshes === 4, "rebuild, layout and both focus changes should invalidate the menu once each");
const after = readGameMenuButtonHeight(TestGameMenu);
assert(after.ok && after.value === 36, "measurement should follow the current visible button pool");
owner.dispose();
rebuildGameMenu();
layoutGameMenu();
assert(refreshes === 4, "a disposed window must receive no further notifications");

for (let open = 0; open < 100; open++) {
    const scope = runtime.scope();
    const subscribed = observeGameMenuLayout(TestGameMenu, scope, () => { refreshes++; });
    if (!subscribed.ok) error(subscribed.reason);
    layoutGameMenu();
    scope.dispose();
    layoutGameMenu();
}
assert(refreshes === 104 && menuHookCount() === 4, "repeated owners must reuse the installed native hooks");

const normal: NativeSkinSurface = { fill: [0.1, 0.1, 0.1], border: [0.2, 0.2, 0.2] };
const styles: GameMenuButtonStyles = {
    normal, pressed: { ...normal, opacity: 0.8 }, disabled: { ...normal, opacity: 0.6 },
    label: {}, disabledLabel: { color: [0.5, 0.5, 0.5, 1] },
};
let stateRefreshes = 0;
let faded = 0;
let surface: NativeSkinSurface | undefined;
let tint: NativeSkinText | undefined;
const skin: NativeWindowSkin = {
    caption: () => ok(false),
    control: () => ok(false),
    place: () => ok(false),
    editBox: () => ok(true),
    editBoxInsets: () => ok(false),
    iconButton: () => ok(false),
    panel: () => ok(true), text: () => ok(true), htmlText: () => ok(true), tint: () => ok(true), restore: () => ok(true),
    button: (_, nextSurface, nextTint) => {
        surface = nextSurface;
        tint = nextTint;
        return ok(true);
    },
    fade: () => { faded++; return ok(true); },
};
const skinScope = runtime.scope();
const paint = createGameMenuButtonPaint(skinScope, () => { stateRefreshes++; });
assert(paint(TestGameMenu, skin, styles).ok && surface === normal && faded === 3, "paint must replace each stock slice");
setStockButtonState("PUSHED");
assert(paint(TestGameMenu, skin, styles).ok && surface === styles.pressed, "the pressed atlas update must change Kumi paint");
setStockButtonState("DISABLED");
assert(paint(TestGameMenu, skin, styles).ok && surface === styles.disabled && tint === styles.disabledLabel, "disabled controls need a distinct face and label");
assert(stateRefreshes === 2, "painting should install a single state listener");
skinScope.dispose();
setStockButtonState("NORMAL");
assert(stateRefreshes === 2, "disposed skin must release its state listener");

setGameMenuCombat(true);
const restricted = closeGameMenu(TestGameMenu);
assert(restricted.ok && !restricted.value && menuCloses() === 0, "combat must leave the native menu open");
setGameMenuCombat(false);
const closed = closeGameMenu(TestGameMenu);
assert(closed.ok && closed.value && menuCloses() === 1, "clients without CloseMenu must fall back to HideUIPanel");
const alreadyClosed = closeGameMenu(TestGameMenu);
assert(alreadyClosed.ok && !alreadyClosed.value && menuCloses() === 1, "a hidden panel must not be closed again");

useNativeMenuClose();
setGameMenuCombat(true);
const lockedAction = closeGameMenu(TestGameMenu);
assert(lockedAction.ok && !lockedAction.value && nativeMenuCloses() === 0, "combat must not run the protected menu action");
setGameMenuCombat(false);
const nativeClosed = closeGameMenu(TestGameMenu);
assert(nativeClosed.ok && nativeClosed.value && nativeMenuCloses() === 1 && menuCloses() === 1,
    "the shortcut must call the native Return to Game handler without dismissing the panel again");

showGamepadFooter(false);
setStockButtonState("NORMAL");
const hoverStyle: NativeSkinSurface = { ...normal, border: [0.2, 0.8, 0.6] };
const themedHover = { ...styles, hover: hoverStyle };
const hoverScope = runtime.scope();
const hoverPaint = createGameMenuButtonPaint(hoverScope, () => {});
let nativeButton: Button | undefined;
let nativeChrome: NativeButtonChromeStyle | undefined;
const nativeHoverSkin: NativeWindowSkin = {
    ...skin,
    control: (control, chrome, options) => {
        assert(options.label === true, "Keep the themed label on the native button");
        nativeButton = control;
        nativeChrome = chrome;
        return ok(true);
    },
};
assert(hoverPaint(TestGameMenu, nativeHoverSkin, themedHover).ok && nativeChrome?.highlight === hoverStyle.border,
    "Use the native highlight layer in place of hover scripts");
const firstButton = nativeButton;
const firstChrome = nativeChrome;
reuseStockButton();
assert(hoverPaint(TestGameMenu, nativeHoverSkin, themedHover).ok && nativeButton === firstButton && nativeChrome === firstChrome
    && clickStockButton() === 1, "Reusing the button keeps native highlight styling and the current click action");
useNativeMenuClose();
loadstring("function TestGameMenu:IsProtected() return false end")();
setGameMenuCombat(true);
const writable = closeGameMenu(TestGameMenu);
assert(writable.ok && writable.value && nativeMenuCloses() === 2, "Unprotected menu can close during lockdown");
setGameMenuCombat(false);
hoverScope.dispose();
print("game-menu: placement, hover, protected restore and 100 repeated owners passed");
