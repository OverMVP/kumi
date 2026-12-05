import { createRuntime } from "../../src/runtime";
import { ok } from "../../src/result";
import type { Frame } from "../../wow/frames";
import {
    closeGameMenu, createGameMenuButtonPaint, observeGameMenuLayout, readGameMenuButtonHeight, readGameMenuFooterClearance,
    visitGameMenuButtons, type GameMenuButtonStyles,
} from "../../wow/game-menu";
import type { NativeSkinSurface, NativeSkinText, NativeWindowSkin } from "../../wow/native-window-skin";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function print(this: void, message: string): void;
declare const TestGameMenu: Frame;
declare function setGameMenuCombat(this: void, locked: boolean): void;
declare function rebuildGameMenu(this: void): void;
declare function layoutGameMenu(this: void): void;
declare function menuCloses(this: void): number;
declare function menuHookCount(this: void): number;
declare function setStockButtonState(this: void, state: string): void;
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
    function HideUIPanel(panel) closes = closes + 1; panel.shown = false end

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
assert(closed.ok && closed.value && menuCloses() === 1, "the shortcut must use the native panel dismissal");
const alreadyClosed = closeGameMenu(TestGameMenu);
assert(alreadyClosed.ok && !alreadyClosed.value && menuCloses() === 1, "a hidden panel must not be closed again");

print("game-menu: 17 passed, 100 repeated owners");
