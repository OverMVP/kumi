import { createRuntime } from "../../src/runtime";
import type { Frame } from "../../wow/frames";
import { observeNativeKeyring, observeNativeLootToasts, observeNativeMenuFrames, readNativeChatBubbleText,
    readNativeKeyring, visitNativeChatBubbles, visitNativeHudWidgetBars, visitNativeLootToasts, visitNativeMenuBackdrops } from "../../wow/native-transient-windows";
import { readNativeSkinRegion } from "../../wow/native-window-skin";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare const Keyring: Frame;
declare const Menu: Frame;
declare const VisibleLootToast: Frame;
declare const VisibleHudBar: Frame;
declare function rearrangeToasts(this: void): void;
declare function showMenu(this: void, hidden: boolean): void;
declare function toggleBag(this: void, bag: number): void;
declare function closeAllBags(this: void): void;
declare function registeredCallbacks(this: void): number;

loadstring(`
    local handlers = {}
    EventRegistry = {}
    function EventRegistry:RegisterCallback(event, handler, owner)
        handlers[event] = handlers[event] or {}
        handlers[event][owner] = handler
    end
    function EventRegistry:UnregisterCallback(event, owner)
        if handlers[event] then handlers[event][owner] = nil end
    end
    local shown = false
    Menu = { IsForbidden = function() return false end }
    local function menuTexture(atlas)
        return {
            IsForbidden = function() return false end,
            IsObjectType = function(_, kind) return kind == "Texture" end,
            GetAtlas = function() return atlas end,
        }
    end
    local adornment = menuTexture("option-icon")
    local backdrop = menuTexture("common-dropdown-bg")
    function Menu:GetRegions() return adornment, backdrop end
    Keyring = { IsForbidden = function() return false end, IsVisible = function() return shown end }
    local speech = { IsForbidden = function() return false end, IsObjectType = function(_, kind) return kind == "FontString" end }
    local bubbleBody = { IsForbidden = function() return false end, String = speech }
    local hiddenBubble = { IsForbidden = function() return true end }
    local bubble = { IsForbidden = function() return false end, IsVisible = function() return true end,
        GetChildren = function() return bubbleBody end }
    C_ChatBubbles = {
        GetAllChatBubbles = function(includeForbidden)
            if includeForbidden then error("forbidden bubbles must not be requested") end
            return {hiddenBubble, bubble}
        end,
    }
    local function toast(visible, forbidden)
        return {
            IsVisible = function() return visible end,
            IsForbidden = function() return forbidden end,
            IsObjectType = function(_, kind) return kind == "Frame" end,
        }
    end
    VisibleLootToast = toast(true, false)
    local activeToasts = {[VisibleLootToast] = true, [toast(false, false)] = true, [toast(true, true)] = true}
    LootAlertSystem = { alertFramePool = {
        EnumerateActive = function() return next, activeToasts, nil end,
    } }
    AlertFrame = toast(true, false)
    function InCombatLockdown() return false end
    function AlertFrame:IsProtected() return false end
    function AlertFrame:UpdateAnchors() end
    function rearrangeToasts() AlertFrame:UpdateAnchors() end
    local function hudBar(visible)
        local bar = toast(visible, false)
        bar.IsObjectType = function(_, kind) return kind == "StatusBar" or kind == "Frame" end
        return bar
    end
    VisibleHudBar = hudBar(true)
    UIWidgetTopCenterContainerFrame = toast(true, false)
    UIWidgetTopCenterContainerFrame.widgetFrames = {
        [120] = { IsForbidden = function() return false end, Bar = VisibleHudBar },
        [121] = { IsForbidden = function() return false end, RightBar = hudBar(false) },
    }
    MirrorTimerContainer = toast(true, false)
    MirrorTimerContainer.mirrorTimers = { VisibleLootToast }
    Enum = { BagIndex = { Keyring = -2 } }
    function ContainerFrameUtil_GetShownFrameForID(id)
        if id == -2 and shown then return Keyring end
    end
    function ToggleBag(id) if id == -2 then shown = not shown end end
    function CloseAllBags() shown = false end
    function toggleBag(id) ToggleBag(id) end
    function closeAllBags() CloseAllBags() end
    function showMenu(hidden)
        local event = hidden and "MenuProxy.OnHide" or "MenuProxy.OnShow"
        for owner, handler in pairs(handlers[event] or {}) do handler(owner, Menu) end
    end
    function registeredCallbacks()
        local count = 0
        for _, subscribers in pairs(handlers) do for _ in pairs(subscribers) do count = count + 1 end end
        return count
    end
    function hooksecurefunc(owner, name, callback)
        if type(owner) == "string" then callback, name, owner = name, owner, _G end
        local previous = owner[name]
        owner[name] = function(...) previous(...); callback(...) end
    end
`)();

function assert(this: void, condition: boolean, problem: string) {
    if (!condition) error(problem);
}

const runtime = createRuntime(() => () => {});
const scope = runtime.scope();
let opens = 0;
let closes = 0;
let keyringChanges = 0;
let anchorChanges = 0;
const menus = observeNativeMenuFrames(scope, frame => {
    assert(frame === Menu, "Observe the displayed menu frame");
    opens++;
}, frame => {
    assert(frame === Menu, "Observe the recycled menu frame");
    closes++;
});
const keyring = observeNativeKeyring(scope, () => { keyringChanges++; });
const lootAnchor = observeNativeLootToasts(scope, () => { anchorChanges++; });
assert(menus.ok && menus.value && keyring.ok && registeredCallbacks() === 2, "Attach to both native menu lifecycle notifications");
for (let cycle = 0; cycle < 100; cycle++) {
    showMenu(false);
    showMenu(true);
}
assert(opens === 100 && closes === 100 && registeredCallbacks() === 2, "Recycle a menu without accumulating observers");
let backdrops = 0;
const menuArt = visitNativeMenuBackdrops(Menu, () => { backdrops++; });
assert(menuArt.ok && backdrops === 1, "Only stock MenuProxy backdrop atlases are taken over");
toggleBag(1);
assert(readNativeKeyring() === undefined && keyringChanges === 0, "Other bag changes neither open nor report the keyring");
toggleBag(-2);
assert(readNativeKeyring() === Keyring && keyringChanges === 1, "Read the keyring following a stock bag binding");
closeAllBags();
assert(readNativeKeyring() === undefined && keyringChanges === 2, "Clear the keyring after the native close command");
let bubbles = 0;
const visited = visitNativeChatBubbles(frame => {
    assert(readNativeChatBubbleText(frame) !== undefined, "Find the stock text without reading the message");
    bubbles++;
});
assert(visited.ok && bubbles === 1, "Only public visible bubbles enter the skin");
let toasts = 0;
const loot = visitNativeLootToasts(frame => {
    assert(frame === VisibleLootToast, "Keep hidden and forbidden alerts out of the skin");
    toasts++;
});
rearrangeToasts();
assert(loot.ok && toasts === 1, "Enumerate only the active and visible loot frame");
assert(lootAnchor.ok && anchorChanges === 1, "Observe the native layout");
let widgetBars = 0;
const widgets = visitNativeHudWidgetBars(frame => {
    assert(frame === VisibleHudBar, "Only visible stock HUD bars enter the skin");
    widgetBars++;
});
assert(widgets.ok && widgetBars === 1, "Visit sparse native HUD widget IDs");
assert(readNativeSkinRegion("Frame", "MirrorTimerContainer.mirrorTimers.1") === VisibleLootToast, "Read numeric parent-array keys");
scope.dispose();
showMenu(false);
toggleBag(-2);
rearrangeToasts();
assert(opens === 100 && keyringChanges === 2 && anchorChanges === 1 && registeredCallbacks() === 0, "Disposal removes native observers");
print("native-transient-windows: 100 menu cycles, keyring, speech bubbles and live loot pool passed");
