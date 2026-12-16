import { ownedMap } from "../../src/owned-collections";
import { ok } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import type { Frame } from "../../wow/frames";
import { observeNativePageRows, observeNativeScrollRows, visitNativePageRows, visitNativeScrollRows } from "../../wow/native-scroll-list";
import { observeNativePanelTabs, observeNativeTabSystem, paintNativePanelTabs, paintNativeSideTabs, paintNativeTabSystem,
    shadeNativeCheckTabs, shadeNativePanelTabs, shadeNativeTabSystem, type NativeTabStyles } from "../../wow/native-tab-skin";
import type { NativeSkinSurface, NativeWindowSkin } from "../../wow/native-window-skin";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function print(this: void, message: string): void;
declare const os: { clock(this: void): number };
declare const NativeScroll: Frame;
declare const NativePage: Frame;
declare const NativeTabs: Frame;
declare const NativeLegacyPanel: Frame;
declare const NativeFirstTab: Frame;
declare const NativeSecondTab: Frame;
declare const NativeLegacyTab: Frame;
declare const NativeIndexedPanel: Frame;
declare const NativeIndexedTab: Frame;
declare const NativeSideTabs: Frame;
declare const NativeCheckTabWindow: Frame;
declare function initializeList(this: void): void;
declare function initializeRow(this: void): void;
declare function setUnreadableRow(this: void, mode: "row" | "visibility" | "none"): void;
declare function countListCallbacks(this: void): number;
declare function turnPage(this: void): void;
declare function changeSelection(this: void): void;
declare function attachStockTabArt(this: void): void;
declare function useNamedCheckTabSelection(this: void): void;
declare function attachLegacyTabArt(this: void): void;
declare function changeLegacySelection(this: void, unrelated: boolean): void;

loadstring(`
    local secret = {}
    function issecretvalue(value) return rawequal(value, secret) end
    function InCombatLockdown() return false end
    function geterrorhandler() return error end

    local function region(kind, shown)
        return {
            IsForbidden = function() return false end,
            IsProtected = function() return false end,
            IsShown = function() return shown end,
            IsObjectType = function(_, target) return kind == target or target == "Frame" and kind == "Button" end,
            HasScript = function(_, script) return script == "OnShow" end,
            HookScript = function() end,
        }
    end

    local function tab(id, selected, enabled)
        local button = region("Button", true)
        button.selected, button.enabled = selected, enabled
        button.Text, button.Left = region("FontString", true), region("Texture", true)
        button.Text.GetPoint = function(_, index)
            if index == 1 then return "CENTER", button, "CENTER", 2, -4 end
        end
        button.GetID = function() return id end
        button.GetFontString = function(self) return self.Text end
        button.IsSelected = function(self) return self.selected end
        button.IsEnabled = function(self) return self.enabled end
        return button
    end

    local scrollRow = region("Frame", true)
    local hidden = region("Frame", false)
    local unknownVisibility = region("Frame", secret)
    local unreadableRow = secret
    local view
    NativeScroll = region("Frame", true)
    function NativeScroll:GetView() return view end
    function NativeScroll:ForEachFrame(visit)
        if not view then error("missing native view") end
        for _, row in ipairs({scrollRow, hidden, unreadableRow}) do
            local result = visit(row, secret)
            if result then return result end
        end
    end
    local callbacks = {}
    function NativeScroll:RegisterCallback(event, callback, owner)
        if event ~= "OnInitializedFrame" then error("unexpected native event") end
        callbacks[owner] = callback
    end
    function NativeScroll:UnregisterCallback(event, owner) callbacks[owner] = nil end
    function NativeScroll:OnViewInitializedFrame(row, data)
        for owner, callback in pairs(callbacks) do callback(owner, row, data) end
    end
    local viewCallback = NativeScroll.OnViewInitializedFrame
    function initializeList() view = {} end
    function initializeRow() viewCallback(NativeScroll, scrollRow, secret) end
    function setUnreadableRow(mode)
        if mode == "row" then unreadableRow = secret
        elseif mode == "visibility" then unreadableRow = unknownVisibility
        else unreadableRow = nil end
    end
    function countListCallbacks()
        local count = 0
        for _ in pairs(callbacks) do count = count + 1 end
        return count
    end

    NativePage = region("Frame", true)
    function NativePage:EnumerateFrames() return ipairs({region("Frame", true), region("Frame", true), hidden}) end
    function NativePage:DisplayViewsForCurrentPage() end
    function turnPage() NativePage:DisplayViewsForCurrentPage() end

    NativeTabs = region("Frame", true)
    NativeFirstTab, NativeSecondTab = tab(1, true, false), tab(2, false, true)
    function NativeTabs:GetTabButton(id) return ({NativeFirstTab, NativeSecondTab})[id] end
    function NativeTabs:SetTabVisuallySelected(id)
        NativeFirstTab.selected, NativeSecondTab.selected = id == 1, id == 2
    end
    function changeSelection() NativeTabs:SetTabVisuallySelected(2) end
    function attachStockTabArt()
        NativeFirstTab.LeftActive = region("Texture", true)
        NativeFirstTab.LeftHighlight = region("Texture", true)
        NativeFirstTab.SelectedHighlight = region("Frame", false)
        NativeFirstTab.SelectedHighlight.Highlight = region("Texture", true)
        NativeFirstTab.Icon = region("Texture", true)
    end

    NativeLegacyPanel = region("Frame", true)
    NativeLegacyTab = tab(1, false, false)
    function PanelTemplates_GetSelectedTab(panel) return panel.selectedTab end
    function PanelTemplates_SetTab(panel, id) panel.selectedTab = id end
    function changeLegacySelection(other) PanelTemplates_SetTab(other and {} or NativeLegacyPanel, 1) end
    NativeIndexedTab = tab(0, false, false)
    NativeIndexedPanel = { Tabs = { NativeIndexedTab }, selectedTab = 1, IsForbidden = function() return false end }

    function attachLegacyTabArt()
        NativeLegacyTab.GetParent = function() return NativeLegacyPanel end
        NativeLegacyTab.LeftActive = region("Texture", false)
        NativeLegacyPanel.RelativeTab = tab(2, false, false)
        NativeLegacyPanel.RelativeTab.GetParent = function() return NativeLegacyPanel end
        NativeLegacyPanel.RelativeTab.LeftHighlight = region("Texture", false)
        NativeIndexedTab.GetParent = function() return NativeIndexedPanel end
        NativeIndexedTab.Left = region("Texture", true)
    end

    NativeSideTabs = region("Frame", true)
    local sideTab = region("Frame", false)
    sideTab.Background, sideTab.SelectedTexture = region("Texture", true), region("Texture", false)
    sideTab.Icon = region("Texture", true)
    NativeSideTabs.Tabs = {sideTab}

    NativeCheckTabWindow = region("Frame", true)
    local checkTab = region("Button", true)
    checkTab.IsObjectType = function(_, target) return target == "CheckButton" or target == "Button" or target == "Frame" end
    local function tabTexture(layer, mask)
        local texture = region("Texture", true)
        texture.GetDrawLayer = function() return layer, 0 end
        if mask then texture.IsObjectType = function(_, target) return target == "Texture" or target == "MaskTexture" end end
        return texture
    end
    local base, checked, unavailable, hover = tabTexture("BACKGROUND"), tabTexture("ARTWORK"), tabTexture("ARTWORK"), tabTexture("HIGHLIGHT")
    checkTab.Icon, checkTab.IconOverlay = tabTexture("ARTWORK"), tabTexture("OVERLAY")
    local mask = tabTexture("ARTWORK", true)
    checkTab.GetRegions = function() return base, checked, unavailable, hover, checkTab.Icon, checkTab.IconOverlay, mask end
    checkTab.GetCheckedTexture = function() return checked end
    checkTab.GetDisabledCheckedTexture = function() return unavailable end
    checkTab.GetHighlightTexture = function() return hover end
    NativeCheckTabWindow.FirstTab = checkTab
    function useNamedCheckTabSelection()
        checkTab.GetDisabledCheckedTexture = function() end
        checkTab.SelectedTexture = unavailable
    end

    function hooksecurefunc(receiver, key, callback)
        if type(receiver) == "string" then callback, key, receiver = key, receiver, _G end
        local method = receiver[key]
        receiver[key] = function(...) method(...); callback(...) end
    end
`)();

function assert(this: void, condition: boolean, problem: string) {
    if (!condition) error(problem);
}

const runtime = createRuntime(() => () => {});
const scope = runtime.scope();
const batch = {};
let events = 0;
let passes = 0;
let rows = 0;
const list = observeNativeScrollRows(NativeScroll, scope, () => {
    events++;
    scope.scheduler.frames.queue(batch, () => {
        passes++;
        const collected = visitNativeScrollRows(NativeScroll, () => { rows++; });
        if (!collected.ok) return collected;
    });
});
assert(list.ok && list.value && visitNativeScrollRows(NativeScroll, () => { rows++; }).ok && rows === 0,
    "Wait for an initialized native data view");
const missingView = visitNativeScrollRows(NativeScroll, () => {}, true);
assert(missingView.ok && !missingView.value, "A missing native view is incomplete");
initializeList();
const restrictedRow = visitNativeScrollRows(NativeScroll, () => {}, true);
assert(restrictedRow.ok && !restrictedRow.value, "A skipped secret row is incomplete");
setUnreadableRow("visibility");
const restrictedVisibility = visitNativeScrollRows(NativeScroll, () => {}, true);
assert(restrictedVisibility.ok && !restrictedVisibility.value, "An unreadable visibility flag is incomplete");
setUnreadableRow("none");
let readableRows = 0;
const complete = visitNativeScrollRows(NativeScroll, () => { readableRows++; }, true);
assert(complete.ok && complete.value && readableRows === 1, "A readable hidden row does not make the realized view incomplete");
setUnreadableRow("row");
const started = os.clock();
for (let frame = 0; frame < 50; frame++) {
    for (let change = 0; change < 10; change++) initializeRow();
    scope.scheduler.frames.step(true);
}
const ms = (os.clock() - started) * 1000;
assert(events === 500 && passes === 50 && rows === 50, "Coalesce 500 initializations and visit only realized readable rows");
scope.scheduler.frames.step(true);
assert(passes === 50, "No work between native initialization batches");

let pages = 0;
const page = observeNativePageRows(NativePage, scope, () => { pages++; });
const pageRows = visitNativePageRows(NativePage, () => { rows++; });
turnPage();
assert(page.ok && page.value && pageRows.ok && pages === 1 && rows === 52, "Read page headers and items without consulting element data");

const fill: NativeSkinSurface = { fill: [0.1, 0.2, 0.3], border: [0.4, 0.5, 0.6] };
const tabs: NativeTabStyles = {
    active: { surface: { ...fill, opacity: 1 }, label: {} }, inactive: { surface: fill, label: {} },
    disabled: { surface: { ...fill, opacity: 0.6 }, label: {} },
};
const drawn = ownedMap<Frame, NativeSkinSurface>();
let art = 0;
let tints = 0;
const tintedArt = new Set<unknown>();
let normalTabTints = 0;
let activeTabTints = 0;
const skin: NativeWindowSkin = {
    caption: () => ok(false),
    control: () => ok(false),
    place: () => ok(false),
    editBox: () => ok(true),
    editBoxInsets: () => ok(false),
    panel: (frame, style) => { drawn.set(frame, style); return ok(true); },
    fade: () => { art++; return ok(true); },
    button: () => ok(false), iconButton: () => ok(false), text: () => ok(true), htmlText: () => ok(true),
    tint: (texture, color, desaturate) => {
        tints++;
        tintedArt.add(texture);
        if (desaturate === true && color === fill.fill) normalTabTints++;
        if (desaturate === true && color === fill.border) activeTabTints++;
        return ok(true);
    },
    restore: () => ok(true),
};
let tabChanges = 0;
const modern = observeNativeTabSystem(NativeTabs, scope, () => { tabChanges++; });
let centeredLabels = 0;
const centered = paintNativeTabSystem(NativeTabs, {
    ...skin,
    panel: () => ok(true),
    fade: () => ok(true),
    place: (_label, placement) => {
        const anchor = placement.existingAnchor;
        assert(anchor?.point === "CENTER" && anchor.relative === "CENTER" && anchor.x === 2 && anchor.y === 0,
            "Center the existing label without changing its horizontal offset");
        centeredLabels++;
        return ok(true);
    },
}, { ...tabs, centerLabelVertically: true });
assert(centered.ok && centeredLabels === 2, "Center selected and idle tabs when requested");
const initialPaint = paintNativeTabSystem(NativeTabs, skin, tabs);
assert(modern.ok && modern.value && initialPaint.ok && drawn.get(NativeFirstTab) === tabs.active.surface
    && drawn.get(NativeSecondTab) === tabs.inactive.surface && art === 2, "Paint the selected disabled tab without changing its state");
changeSelection();
const changed = paintNativeTabSystem(NativeTabs, skin, tabs);
assert(changed.ok && drawn.get(NativeSecondTab) === tabs.active.surface && drawn.get(NativeFirstTab) === tabs.disabled.surface
    && tabChanges === 1, "Use actual selection after a programmatic switch");

const legacy = observeNativePanelTabs(NativeLegacyPanel, scope, () => { tabChanges++; });
changeLegacySelection(true);
assert(legacy.ok && tabChanges === 1, "Ignore selection from another legacy panel");
changeLegacySelection(false);
const legacyPaint = paintNativePanelTabs(NativeLegacyPanel, ["NativeLegacyTab"], skin, tabs);
assert(legacyPaint.ok && tabChanges === 2 && drawn.get(NativeLegacyTab) === tabs.active.surface, "Follow the native panel's selected identifier");
assert(paintNativePanelTabs(NativeIndexedPanel, ["NativeIndexedTab"], skin, tabs).ok
    && drawn.get(NativeIndexedTab) === tabs.active.surface, "Follow the native tab array when indexed buttons have no frame ID");
assert(paintNativeSideTabs(NativeSideTabs, skin, tabs).ok && tints === 2,
    "Tint both state textures of a side tab while preserving its icon and visibility");
attachStockTabArt();
const stock = shadeNativeTabSystem(NativeTabs, skin, fill.fill, fill.border);
assert(stock.ok && normalTabTints === 3 && activeTabTints === 2 && tints === 7,
    "Shade the native normal, selected and hover faces and the selected underline while leaving the icon alone");
const checkTabs = shadeNativeCheckTabs(NativeCheckTabWindow, ["FirstTab"], skin, fill.fill, fill.border, [0.7, 0.7, 0.7]);
assert(checkTabs.ok && normalTabTints === 4 && activeTabTints === 4 && tints === 11,
    "Shade normal, checked, disabled checked and hover art while preserving icons, overlays and masks");
useNamedCheckTabSelection();
const namedCheckTabs = shadeNativeCheckTabs(NativeCheckTabWindow, ["FirstTab"], skin, fill.fill, fill.border, [0.7, 0.7, 0.7]);
assert(namedCheckTabs.ok && normalTabTints === 5 && activeTabTints === 6 && tints === 15,
    "Shade the named selected face without a disabled checked texture");
attachLegacyTabArt();
const legacyDark = shadeNativePanelTabs(NativeLegacyPanel, ["NativeLegacyTab", "RelativeTab", "NativeIndexedTab"], skin, fill.fill, fill.border);
// Every shaded tab keeps its Left face: Left and LeftActive on the global tab, Left and LeftHighlight on the related one.
assert(legacyDark.ok && normalTabTints === 8 && activeTabTints === 7 && tints === 19
    && !tintedArt.has((NativeIndexedTab as unknown as { Left: unknown }).Left),
    "Shade related global and relative legacy tabs and skip a global tab owned by another panel");

scope.dispose();
initializeRow();
turnPage();
changeSelection();
changeLegacySelection(false);
assert(events === 500 && pages === 1 && tabChanges === 2 && countListCallbacks() === 0,
    "Disposal stops callbacks and unregisters the ScrollBox owner");
print("native-window-collections: 500 native row updates in " + String(Math.round(ms * 100) / 100) + " ms, 50 paint passes");
