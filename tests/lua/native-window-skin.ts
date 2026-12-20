import { createRuntime } from "../../src/runtime";
import type { Button, FontString, Frame, FrameMap, Texture } from "../../wow/frames";
import { inspectNativeRegionChildOf, visitNativeFontStrings, visitNativeTextureAtlases, visitNativeTextureFile, visitNativeTextureLayers } from "../../wow/native-window-art";
import { visitNativeFramePool } from "../../wow/native-frame-pool";
import { createNativeWindowSkin, createNativeSkinUpdates, inspectNativeSkinRegion, isNativeSkinTexture, readNativeSkinRegion, readNativeTextColor, type NativeSkinSurface } from "../../wow/native-window-skin";
import { ok as completed } from "../../src/result";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare const os: { clock(this: void): number };
declare function combat(this: void, locked: boolean): void;
declare function fireRegen(this: void): void;
declare function panelPaints(this: void): number;
declare function panelTextures(this: void): number;
declare function skinArt(this: void, file: string): Texture;
declare function measuredPanelTextures(this: void): number;
declare function visibleGlyphs(this: void): number;
declare function glyphAlpha(this: void): number;
declare function glyphRed(this: void): number;
declare function iconEvent(this: void, script: string): void;
declare function markSecret(this: void, frame: Frame): void;
declare function blockHeader(this: void, blocked: boolean): void;
declare function hidePaintReads(this: void, hidden: boolean): void;
declare function hideTitleWrap(this: void, hidden: boolean): void;
declare function hideIconAlpha(this: void, hidden: boolean): void;
declare function refuseFontRestore(this: void, refused: boolean): void;
declare const TestWindow: Frame;
declare const TestNativeSearch: FrameMap["EditBox"];
declare const TestColumnFace: Texture;
declare const TestPanelPool: object;
declare const TestPublicWindow: Frame;
declare const TestManagedPanel: Frame;
declare function panelLayoutUpdates(this: void): number;
declare function failNextPanelLayout(this: void): void;
declare const TestPlacementControl: Frame;
declare const TestMenuProxy: Frame;
declare const TestChromeButton: Button;
declare const TestChromeFace: Texture;
declare const TestChromeIcon: Texture;
declare const TestChromeLabel: FontString;
declare function chromeEvent(this: void, script: string): void;
declare function chromeDropdown(this: void, opened: boolean): void;
declare function resizeChromeButton(this: void, width: number): void;
declare function captionRegion(this: void): FontString;
declare function captionCount(this: void): number;
declare const TestDecoration: Texture;
declare const TestTitle: FontString;
declare const TestPublicDecoration: Texture;
declare const TestControl: Button;
declare const TestControlFace: Texture;
declare const TestIcon: Button;
declare const TestIconFace: Texture;
declare const TestIconDisabledFace: Texture;
declare const TestSearch: FrameMap["EditBox"];
declare const TestMailBody: FrameMap["SimpleHTML"];
declare const TestMailPaper: Texture;
declare function hideHeadingColor(this: void, hidden: boolean): void;

loadstring(`
    local locked, regen, paints, textures = false, nil, 0, 0
    local panelArt = {}
    local lastCaption, captions = nil, 0
    local secret = {}
    local methods = {}
    local function region(kind, parent, protected)
        return setmetatable({
            kind = kind, parent = parent, protected = protected, alpha = 1,
            font = "Stock.ttf", height = 14, flags = "", ink = { .8, .7, .6, 1 }, text = "Fixture label",
        }, { __index = methods })
    end
    local function writable(self)
        if locked and (self.protected or self.parent and self.parent.protected) then error("protected fixture write") end
    end
    function methods:IsForbidden() return self.forbidden == true end
    function methods:IsProtected() return self.protected == true end
    function methods:GetTextInsets() return unpack(self.insets) end
    function methods:SetTextInsets(left, right, top, bottom) self.insets = { left, right, top, bottom } end
    function methods:IsObjectType(kind)
        return self.kind == kind or (self.kind == "Button" or self.kind == "EditBox") and kind == "Frame"
    end
    function methods:GetParent() return self.parent end
    function methods:GetWidth() return self.width or 240 end
    function methods:GetHeight() return 180 end
    function methods:GetEffectiveScale() return 1 end
    function methods:GetAlpha() return self.alphaHidden and secret or self.alpha end
    function methods:SetAlpha(a) writable(self); self.alpha = a end
    function methods:GetFont() return self.textHidden and secret or self.font, self.height, self.flags end
    function methods:SetFont(file, height, flags)
        writable(self)
        if self.refuseFont and file == "Stock.ttf" then return false end
        self.font, self.height, self.flags = file, height, flags
        return true
    end
    function methods:GetTextColor()
        if self.textHidden then return secret end
        return unpack(self.ink)
    end
    function methods:GetText() return self.text end
    function methods:SetText(text) writable(self); self.text = text end
    function methods:CanWordWrap() return self.wordWrap ~= false end
    function methods:CanNonSpaceWrap() return self.nonSpaceWrap == true end
    function methods:GetMaxLines() return self.wrapHidden and secret or self.maxLines or 0 end
    function methods:SetWordWrap(value) writable(self); self.wordWrap = value end
    function methods:SetNonSpaceWrap(value) writable(self); self.nonSpaceWrap = value end
    function methods:SetMaxLines(value) writable(self); self.maxLines = value end
    function methods:SetJustifyH() end
    function methods:CreateFontString()
        writable(self)
        lastCaption = region("FontString", self)
        captions = captions + 1
        return lastCaption
    end
    function captionRegion() return lastCaption end
    function captionCount() return captions end
    function methods:GetNormalTexture() return self.normal end
    function methods:GetPushedTexture() return self.pushed end
    function methods:GetDisabledTexture() return self.disabled end
    function methods:IsEnabled() return self.enabled ~= false end
    function methods:HasScript() return true end
    function methods:HookScript(script, action)
        self.hooks = self.hooks or {}
        self.hooks[script] = action
    end
    function methods:GetRegions() return unpack(self.regions or {}) end
    function methods:GetChildren() return unpack(self.children or {}) end
    function methods:GetDrawLayer() return self.layer or "ARTWORK", 0 end
    function methods:GetAtlas() return self.atlas end
    function methods:GetTextureFilePath() return self.filePath end
    function methods:GetDesaturation() return self.desaturation or 0 end
    function methods:SetDesaturation(strength) writable(self); self.desaturation = strength end
    function methods:GetFontString() return self.label end
    function methods:SetTextColor(r, g, b, a)
        writable(self)
        self.ink = { r, g, b, a }
    end
    methods.GetVertexColor = methods.GetTextColor
    methods.SetVertexColor = methods.SetTextColor
    function methods:CreateTexture()
        writable(self)
        textures = textures + 1
        local texture = region("Texture", self)
        table.insert(panelArt, texture)
        return texture
    end
    function methods:SetColorTexture() writable(self); paints = paints + 1 end
    function methods:SetTexture(asset) writable(self); self.asset = asset end
    function methods:SetTexCoord() end
    function methods:ClearAllPoints() end
    function methods:SetPoint() end
    function methods:SetSize() end
    function methods:Show() writable(self); self.shown = true end
    function methods:Hide() writable(self); self.shown = false end
    function methods:SetShown(shown) if shown then self:Show() else self:Hide() end end
    function methods:IsShown() return self.shown ~= false end
    function methods:SetAllPoints() end
    function methods:SetScript(script, action) if script == "OnEvent" then regen = action end end
    function methods:RegisterEvent() end
    function methods:UnregisterEvent() end
    function CreateFrame() return region("Frame") end
    function issecretvalue(value) return value == secret end
    function InCombatLockdown() return locked end
    function GetPhysicalScreenSize() return 1920, 1080 end
    function geterrorhandler() return error end
    function combat(value) locked = value end
    function fireRegen() if regen then regen() end end
    function panelPaints() return paints end
    function panelTextures() return textures end
    function skinArt(file)
        for _, texture in ipairs(panelArt) do
            if texture.asset == file then return texture end
        end
        error("missing " .. file)
    end
    function measuredPanelTextures()
        local count = 0
        for _, texture in ipairs(panelArt) do
            if not texture.ignoreInLayout then count = count + 1 end
        end
        return count
    end
    function visibleGlyphs()
        local count = 0
        for _, texture in ipairs(panelArt) do
            if texture.shown and texture.asset == "KumiClose.tga" then count = count + 1 end
        end
        return count
    end
    function glyphAlpha()
        for _, texture in ipairs(panelArt) do
            if texture.shown and texture.asset == "KumiClose.tga" then return texture.alpha end
        end
    end
    function glyphRed()
        for _, texture in ipairs(panelArt) do
            if texture.shown and texture.asset == "KumiClose.tga" then return texture.ink[1] end
        end
    end
    function iconEvent(script)
        if script == "OnDisable" then TestIcon.enabled = false end
        if script == "OnEnable" then TestIcon.enabled = true end
        TestIcon.hooks[script](TestIcon, "LeftButton")
    end
    function markSecret(frame) frame.Secret = secret end
    function blockHeader(value) TestWindow.Header.forbidden = value end
    function hideTitleWrap(value) TestTitle.wrapHidden = value end
    function hidePaintReads(value)
        TestDecoration.alphaHidden = value
        TestTitle.textHidden = value
    end
    function hideIconAlpha(value) TestIconFace.alphaHidden = value end
    function refuseFontRestore(value) TestTitle.refuseFont = value end
    TestWindow = region("Frame", nil, true)
    TestNativeSearch = region("EditBox", TestWindow)
    TestNativeSearch:SetTextInsets(12, 14, 2, 3)
    TestDecoration = region("Texture", TestWindow)
    TestTitle = region("FontString", TestWindow)
    TestWindow.Border = TestDecoration
    TestWindow.Header = region("Frame", TestWindow)
    TestWindow.Header.Text = TestTitle
    TestPanelPool = { EnumerateActive = function() return next, { [TestWindow.Header] = true }, nil end }
    TestWindow.children = { TestWindow.Header }
    TestColumnFace = region("Texture", TestWindow.Header)
    TestColumnFace.filePath = "Interface/Stock/Column.blp"
    local headerIcon = region("Texture", TestWindow.Header)
    headerIcon.filePath = "Interface/Stock/Arrow.blp"
    TestWindow.Header.regions = { TestColumnFace, headerIcon }
    local nestedAddon = region("Frame", TestWindow.Header)
    local nestedFace = region("Texture", nestedAddon)
    nestedFace.filePath = TestColumnFace.filePath
    nestedAddon.regions = { nestedFace }
    TestWindow.Header.children = { nestedAddon }
    TestDecoration.atlas = "confirmed-stock-border"
    local anonymousBackground = region("Texture", TestWindow)
    anonymousBackground.layer = "BACKGROUND"
    TestWindow.regions = { TestDecoration, anonymousBackground, TestTitle }
    TestPublicWindow = region("Frame", nil, false)
    TestManagedPanel = region("Frame", nil, false)
    TestManagedPanel.width = 338
    TestManagedPanel.height = 424
    function TestManagedPanel:GetHeight() return self.height end
    function TestManagedPanel:SetSize(width, height) writable(self); self.width, self.height = width, height end
    local panelUpdates = 0
    local panelUpdateFails = false
    function TestManagedPanel:GetNumPoints() return 0 end
    function TestManagedPanel:SetWidth(width) writable(self); self.width = width end
    function UpdateUIPanelPositions(frame)
        if locked or frame ~= TestManagedPanel or not frame:IsShown() then error("invalid panel layout update") end
        if panelUpdateFails then
            panelUpdateFails = false
            error("panel layout failed")
        end
        panelUpdates = panelUpdates + 1
    end
    function panelLayoutUpdates() return panelUpdates end
    function failNextPanelLayout() panelUpdateFails = true end
    TestPlacementControl = region("Button", TestPublicWindow, true)
    local placementWidth, placementHeight = 28, 30
    local placementPoints = { { "TOPRIGHT", TestPublicWindow, "TOPRIGHT", 0, 3 } }
    function TestPlacementControl:GetWidth() return placementWidth end
    function TestPlacementControl:GetHeight() return placementHeight end
    function TestPlacementControl:SetSize(width, height)
        writable(self)
        placementWidth, placementHeight = width, height
    end
    function TestPlacementControl:SetWidth(width) writable(self); placementWidth = width end
    function TestPlacementControl:SetHeight(height) writable(self); placementHeight = height end
    function TestPlacementControl:GetNumPoints() return #placementPoints end
    function TestPlacementControl:GetPoint(index) return unpack(placementPoints[index or 1]) end
    function TestPlacementControl:ClearAllPoints() writable(self); placementPoints = {} end
    function TestPlacementControl:SetPoint(point, target, relative, x, y)
        writable(self)
        if x == -99 then error("test a rejected control anchor") end
        local anchor = { point, target, relative, x, y }
        for index, existing in ipairs(placementPoints) do
            if existing[1] == point then placementPoints[index] = anchor; return end
        end
        table.insert(placementPoints, anchor)
    end
    TestMenuProxy = region("Frame", nil, false)
    TestMenuProxy.isMenuProxy = true
    TestMenuProxy.CreateTexture = nil
    local originalIndex = getmetatable(TestMenuProxy).__index
    setmetatable(TestMenuProxy, { __index = function(frame, key)
        if key == "CreateTexture" then error("The compositor forbids CreateTexture lookup") end
        if type(originalIndex) == "function" then return originalIndex(frame, key) end
        return originalIndex[key]
    end })
    TestPublicDecoration = region("Texture", TestPublicWindow)
    TestChromeButton = region("Button", TestPublicWindow)
    TestChromeFace = region("Texture", TestChromeButton)
    TestChromeIcon = region("Texture", TestChromeButton)
    TestChromeLabel = region("FontString", TestChromeButton)
    TestChromeButton.Icon = TestChromeIcon
    TestChromeButton.Text = TestChromeLabel
    TestChromeButton.regions = { TestChromeFace, TestChromeIcon, TestChromeLabel }
    function TestChromeButton:IsMenuOpen() return self.open == true end
    function TestChromeButton:OnMenuOpened() self.open = true end
    function TestChromeButton:OnMenuClosed() self.open = false end
    function hooksecurefunc(frame, key, hook)
        local original = frame[key]
        frame[key] = function(self, ...) original(self, ...); hook(self, ...) end
    end
    function chromeDropdown(opened)
        if opened then TestChromeButton:OnMenuOpened() else TestChromeButton:OnMenuClosed() end
    end
    function chromeEvent(script)
        if script == "OnDisable" then TestChromeButton.enabled = false end
        if script == "OnEnable" then TestChromeButton.enabled = true end
        TestChromeButton.hooks[script](TestChromeButton, "LeftButton")
    end
    function resizeChromeButton(width)
        TestChromeButton.width = width
        chromeEvent("OnSizeChanged")
    end
    TestControl = region("Button", TestPublicWindow)
    TestControlFace = region("Texture", TestControl)
    TestControl.normal = TestControlFace
    TestControl.label = region("FontString", TestControl)
    TestIcon = region("Button", TestPublicWindow)
    TestIconFace = region("Texture", TestIcon)
    TestIcon.normal = TestIconFace
    TestIconDisabledFace = region("Texture", TestIcon)
    TestIcon.disabled = TestIconDisabledFace
    TestSearch = region("EditBox", TestPublicWindow)
    TestMailBody = region("SimpleHTML", TestPublicWindow)
    TestMailPaper = region("Texture", TestPublicWindow)
    local htmlColors = { P = {.1, .2, .3, 1}, H1 = {.2, .3, .4, 1}, H2 = {.2, .3, .4, 1}, H3 = {.2, .3, .4, 1} }
    local hideHeading = false
    function hideHeadingColor(hidden) hideHeading = hidden end
    function TestMailBody:GetTextColor(tag)
        if tag == "H3" and hideHeading then return secret end
        return unpack(htmlColors[tag])
    end
    function TestMailBody:SetTextColor(tag, r, g, b, a)
        writable(self)
        htmlColors[tag] = {r, g, b, a}
    end
`)();

function assert(this: void, condition: boolean, problem: string) {
    if (!condition) error(problem);
}

const runtime = createRuntime(() => () => {});
const scope = runtime.scope();
const created = createNativeWindowSkin(scope);
if (!created.ok) error(created.reason);
const skin = created.value;
let layouts = 0, paints = 0, contents = 0;
const updates = createNativeSkinUpdates(scope, skin, {
    layout: () => { layouts++; return completed(layouts > 1); },
    content: () => { contents++; return completed(true); },
    appearance: () => { paints++; return completed(true); },
});
if (!updates.ok) error(updates.reason);
updates.value.updateAppearance();
updates.value.updateAppearance();
scope.scheduler.frames.step(true);
assert(paints === 1 && layouts === 0 && contents === 0, "Hover only repaints, once per frame");
updates.value.updateAll();
scope.scheduler.frames.step(true);
updates.value.updateAppearance();
scope.scheduler.frames.step(true);
assert(layouts === 1 && paints === 3, "Hover does not retry blocked geometry");
updates.value.retry();
scope.scheduler.frames.step(true);
assert(layouts === 2 && paints === 3 && contents === 1, "Retry only a deferred layout");
const fill: NativeSkinSurface = { fill: [0.08, 0.1, 0.12], border: [0.2, 0.4, 0.4] };

const padded = skin.editBoxInsets(TestNativeSearch, 32, 24);
const [paddedLeft, paddedRight, paddedTop, paddedBottom] = TestNativeSearch.GetTextInsets();
assert(padded.ok && padded.value && paddedLeft === 32 && paddedRight === 24 && paddedTop === 2 && paddedBottom === 3,
    "Borrow horizontal insets without changing vertical padding");
const editPeer = createNativeWindowSkin(runtime.scope());
if (!editPeer.ok) error(editPeer.reason);
const claimedInsets = editPeer.value.editBoxInsets(TestNativeSearch, 20, 20);
assert(claimedInsets.ok && !claimedInsets.value, "Another skin cannot replace leased insets");
TestNativeSearch.SetTextInsets(32, 28, 5, 6);
const unpadded = skin.restore();
const [insetsAfterLeft, insetsAfterRight, insetsAfterTop, insetsAfterBottom] = TestNativeSearch.GetTextInsets();
assert(unpadded.ok && unpadded.value && insetsAfterLeft === 12 && insetsAfterRight === 28 && insetsAfterTop === 5 && insetsAfterBottom === 6,
    "Restore the borrowed side and preserve newer native changes");

assert(readNativeSkinRegion("Frame", "TestWindow") === TestWindow, "Read the documented native global");
assert(readNativeSkinRegion("FontString", "Header.Text", TestWindow) === TestTitle, "Read a nested native region");
assert(readNativeSkinRegion("Texture", "Header.Text", TestWindow) === undefined, "Reject a region of the wrong type");
assert(inspectNativeRegionChildOf(TestTitle, TestWindow) === true, "Resolve the current native parent of a shared FontString");
const testHeader = readNativeSkinRegion("Frame", "Header", TestWindow);
if (testHeader === undefined) error("Could not read the native header");
assert(inspectNativeRegionChildOf(TestTitle, testHeader) === false, "Distinguish a different owner from an unreadable one");
const visiblePool = visitNativeFramePool(TestPanelPool, () => undefined, true);
assert(visiblePool.ok && visiblePool.value, "The known active frames can be fully inspected");
blockHeader(true);
assert(inspectNativeRegionChildOf(TestTitle, testHeader) === undefined, "An inaccessible owner gives an unknown result");
const blockedPool = visitNativeFramePool(TestPanelPool, () => undefined, true);
assert(blockedPool.ok && !blockedPool.value, "A forbidden active frame makes the pool incomplete");
blockHeader(false);
let foundLabels = 0;
const stockLabels = visitNativeFontStrings(TestWindow, label => {
    assert(label === TestTitle, "Find only the direct native FontString");
    foundLabels++;
});
assert(stockLabels.ok && stockLabels.value && foundLabels === 1, "Read anonymous native text alongside textures");
assert(readNativeTextColor(TestTitle) !== undefined, "Read the original ink of a native FontString");
const originalMarkup = "||cff000000 |cFF000000Topic|r and |cff00ccff|Hquest:1|h[Reward |cFf000000note|r]|h|r";
const newMarkup = "||cff000000 |cffffffffTopic|r and |cff00ccff|Hquest:1|h[Reward |cffffffffnote|r]|h|r";
const labelSkin = createNativeWindowSkin(runtime.scope(), undefined, { restoreDocumentTogether: true });
if (!labelSkin.ok) error("Could not create an inline text owner");
TestTitle.SetText(originalMarkup);
assert(labelSkin.value.text(TestTitle, { inlineBlack: [1, 1, 1] }).ok
    && TestTitle.GetText() === newMarkup, "Lift black markup while preserving links and their colors");
assert(labelSkin.value.restore().ok && TestTitle.GetText() === originalMarkup, "Restore the original text at release");
labelSkin.value.text(TestTitle, { inlineBlack: [1, 1, 1] });
TestTitle.SetText("Native text changed");
assert(labelSkin.value.restore().ok && TestTitle.GetText() === "Native text changed", "Preserve text updated by the native owner");
const gearName = "Длинное название комплекта экипировки";
TestTitle.SetText(gearName);
TestTitle.SetNonSpaceWrap(true);
TestTitle.SetMaxLines(3);
const oneLine = labelSkin.value.text(TestTitle, { singleLine: true });
assert(oneLine.ok && oneLine.value && !TestTitle.CanWordWrap() && !TestTitle.CanNonSpaceWrap()
    && TestTitle.GetMaxLines() === 1 && TestTitle.GetText() === gearName, "Limit display to one line without shortening the native name");
assert(labelSkin.value.text(TestTitle, { singleLine: true }).ok, "Repaint a pooled single-line label");
TestTitle.SetMaxLines(2);
const releasedWrap = labelSkin.value.restore();
assert(releasedWrap.ok && releasedWrap.value && TestTitle.CanWordWrap() && TestTitle.CanNonSpaceWrap()
    && TestTitle.GetMaxLines() === 2, "Restore wrapping while preserving a later native line limit");
const partialWrapSkin = createNativeWindowSkin(runtime.scope());
if (!partialWrapSkin.ok) error(partialWrapSkin.reason);
TestChromeLabel.SetMaxLines(3);
assert(partialWrapSkin.value.text(TestChromeLabel, { singleLine: true }).ok
    && partialWrapSkin.value.text(TestTitle, { singleLine: true }).ok, "Limit two labels before a partial restore");
hideTitleWrap(true);
const partialWrap = partialWrapSkin.value.restore();
assert(partialWrap.ok && !partialWrap.value && TestChromeLabel.GetMaxLines() === 3, "Restore the readable label immediately");
TestChromeLabel.SetMaxLines(1);
hideTitleWrap(false);
const retriedWrap = partialWrapSkin.value.restore();
assert(retriedWrap.ok && retriedWrap.value && TestTitle.GetMaxLines() === 2 && TestChromeLabel.GetMaxLines() === 1,
    "Retry only the outstanding label and preserve later reuse of the released label");
TestChromeLabel.SetMaxLines(0);
let matchedArt = 0;
const stockArt = visitNativeTextureAtlases(TestWindow, ["confirmed-stock-border"], art => {
    assert(art === TestDecoration, "Take only the named stock atlas");
    matchedArt++;
}, true);
assert(stockArt.ok && matchedArt === 1, "Leave unrelated regions and controls untouched");
let backgroundArt = 0;
const stockBackground = visitNativeTextureLayers(TestWindow, ["BACKGROUND"], art => {
    assert(art !== TestDecoration, "Do not select a texture on the artwork layer");
    backgroundArt++;
});
assert(stockBackground.ok && backgroundArt === 1, "Match the anonymous background directly on the frame");
let matchingFiles = 0;
const rootFiles = visitNativeTextureFile(TestWindow, "interface/stock/column", () => { matchingFiles++; });
assert(rootFiles.ok && matchingFiles === 0, "Keep texture file matching local by default");
const columnFiles = visitNativeTextureFile(TestWindow, "interface/stock/column", art => {
    assert(art === TestColumnFace, "Match the exact file, leaving other child and descendant artwork untouched");
    matchingFiles++;
}, true);
assert(columnFiles.ok && matchingFiles === 1, "Include immediate children only when requested");
TestColumnFace.SetVertexColor(0.75, 0.5, 0.25, 0.5);
assert(skin.tint(TestColumnFace, [0.5, 0.5, 0.5], "multiply").ok, "Shade the native color");
assert(skin.tint(TestColumnFace, [0.5, 0.5, 0.5], "multiply").ok, "Repaint the same color");
const [dimRed, dimGreen, dimBlue, dimAlpha] = TestColumnFace.GetVertexColor();
assert(dimRed === 0.375 && dimGreen === 0.25 && dimBlue === 0.125 && dimAlpha === 0.5,
    "Keep native hue and alpha without compounding the shade");
TestColumnFace.SetVertexColor(0.25, 0.5, 1, 0.75);
assert(skin.tint(TestColumnFace, [0.5, 0.5, 0.5], "multiply").ok, "Shade a new native color after reuse");
const [updatedDimRed, , updatedDimBlue, updatedDimAlpha] = TestColumnFace.GetVertexColor();
assert(updatedDimRed === 0.125 && updatedDimBlue === 0.5 && updatedDimAlpha === 0.75, "Use the latest native color");
assert(skin.restore().ok, "Release the texture shade");
const [restoredDimRed, restoredDimGreen, restoredDimBlue, restoredDimAlpha] = TestColumnFace.GetVertexColor();
assert(restoredDimRed === 0.25 && restoredDimGreen === 0.5 && restoredDimBlue === 1 && restoredDimAlpha === 0.75,
    "Restore the latest native color and preserve alpha when disabled");
assert(readNativeSkinRegion("SimpleHTML", "TestMailBody") === TestMailBody, "Recognize native document regions");
hideHeadingColor(true);
const deniedHtml = skin.htmlText(TestMailBody, [1, 1, 1, 1]);
const [unpaintedParagraph] = TestMailBody.GetTextColor("P");
assert(deniedHtml.ok && !deniedHtml.value && unpaintedParagraph === 0.1, "Unreadable heading leaves the document intact");
hideHeadingColor(false);
const paintedHtml = skin.htmlText(TestMailBody, [1, 1, 1, 1]);
const [paintedParagraph] = TestMailBody.GetTextColor("P");
const [paintedHeading] = TestMailBody.GetTextColor("H3");
assert(paintedHtml.ok && paintedHtml.value && paintedParagraph === 1 && paintedHeading === 1, "Recolor the document's text roles");
TestMailBody.SetTextColor("H3", 0.3, 0.4, 0.5, 1);
assert(skin.restore().ok, "Restore the document");
const [restoredParagraph] = TestMailBody.GetTextColor("P");
const [restoredHeading] = TestMailBody.GetTextColor("H3");
assert(restoredParagraph === 0.1 && restoredHeading === 0.3, "Restore only the text roles still owned by the skin");
const document = createNativeWindowSkin(scope, undefined, { restoreDocumentTogether: true });
if (!document.ok) error(document.reason);
assert(document.value.htmlText(TestMailBody, [1, 1, 1, 1]).ok && document.value.fade(TestMailPaper).ok,
    "Set up readable document ink and paper together");
hideHeadingColor(true);
const waitingForDocument = document.value.restore();
assert(waitingForDocument.ok && !waitingForDocument.value && TestMailPaper.GetAlpha() === 0,
    "Keep the paper dark if a document text role is temporarily unreadable");
hideHeadingColor(false);
const restoredDocument = document.value.restore();
const [documentParagraph] = TestMailBody.GetTextColor("P");
assert(restoredDocument.ok && restoredDocument.value && TestMailPaper.GetAlpha() === 1 && documentParagraph === 0.1,
    "Restore parchment and text on the same pass when both are writable");
markSecret(TestWindow);
assert(readNativeSkinRegion("Frame", "Secret.Widget", TestWindow) === undefined, "Do not inspect secret fields");
blockHeader(true);
assert(readNativeSkinRegion("FontString", "Header.Text", TestWindow) === undefined, "Do not read an accessible descendant through a forbidden frame");
assert(!inspectNativeSkinRegion("FontString", "Header.Text", TestWindow).ok, "Treat blocked document roles differently from missing roles");
const missing = inspectNativeSkinRegion("FontString", "NoSuchLabel", TestWindow);
assert(missing.ok && missing.value === undefined, "A confirmed absent role can be optional");
blockHeader(false);

const coldStart = os.clock();
assert(skin.panel(TestWindow, fill).ok && skin.fade(TestDecoration).ok, "Paint the owned chrome and mute the selected decoration");
const coldMs = (os.clock() - coldStart) * 1000;
const coldTextures = panelTextures();
assert(TestDecoration.GetAlpha() === 0 && panelPaints() === 5 && panelTextures() === 5, "Chrome uses a fill and four native pixel edges");
assert(measuredPanelTextures() === 0, "Resizable native dialogs ignore all Kumi panel art in their layout");
assert(skin.panel(TestWindow, fill).ok && panelPaints() === 5, "Repeated paint of a stable panel is a no-op");
assert(skin.text(TestTitle, { height: 13 }).ok, "Size a reusable line without overriding its native color");
const [lineFace, lineSize] = TestTitle.GetFont();
const [lineRed, lineGreen, lineBlue] = TestTitle.GetTextColor();
assert(lineFace === "Stock.ttf" && lineSize === 13 && lineRed === .8 && lineGreen === .7 && lineBlue === .6,
    "Fixed font height preserves the native face and semantic colors");
assert(skin.text(TestTitle, { font: "Kumi.ttf", scale: 1.1, color: [1, 1, 1, 1] }).ok, "Style a confirmed title");
assert(skin.text(TestTitle, { font: "Kumi.ttf", scale: 1.1 }).ok, "Repeat the font scale without compounding");
const [reskinnedFont, reskinnedSize] = TestTitle.GetFont();
assert(reskinnedFont === "Kumi.ttf" && reskinnedSize === 15, "Apply the scale to the original height");

const peer = createNativeWindowSkin(runtime.scope());
if (!peer.ok) error(peer.reason);
const claimed = peer.value.panel(TestWindow, fill);
assert(claimed.ok && claimed.value === false, "A competing skin cannot allocate another shell over the same frame");
const proxyPaint = peer.value.panel(TestMenuProxy, fill);
assert(proxyPaint.ok && !proxyPaint.value, "The menu proxy must keep its native backdrop without looking up CreateTexture");

combat(true);
const denied = skin.fade(TestDecoration);
assert(denied.ok && denied.value === false, "Combat defers updates for a protected parent");
const permitted = skin.fade(TestPublicDecoration);
assert(permitted.ok && permitted.value && TestPublicDecoration.GetAlpha() === 0, "An unprotected panel can be styled during combat");
const pending = skin.restore();
assert(pending.ok && pending.value === false, "Restore defers only the protected changes");
assert(TestPublicDecoration.GetAlpha() === 1 && TestDecoration.GetAlpha() === 0, "Restore the writable part immediately");
assert(peer.value.fade(TestPublicDecoration).ok, "A new lease can claim the released writable decoration");
scope.dispose();
combat(false);
fireRegen();
const [restoredFont, restoredSize] = TestTitle.GetFont();
const [restoredRed] = TestTitle.GetTextColor();
assert(TestDecoration.GetAlpha() === 1 && restoredFont === "Stock.ttf" && restoredSize === 14 && restoredRed === 0.8,
    "Restore native alpha, original font and color after combat even on disposal");
assert(TestPublicDecoration.GetAlpha() === 0, "Deferred restore cannot overwrite a later owner's alpha");

const other = peer.value;
assert(other.fade(TestDecoration).ok, "A later lease can claim released art");
TestDecoration.SetAlpha(0.65);
assert(other.restore().ok && TestDecoration.GetAlpha() === 0.65, "Leave alpha changes from another owner in place");
assert(other.panel(TestWindow, fill).ok && other.restore().ok && other.panel(TestWindow, fill).ok,
    "A profile toggle can reuse its own chrome");
assert(panelTextures() === 5, "A new lease and repeated enables reuse the original native textures");
const icon = other.button(TestIcon, fill, { font: "Kumi.ttf" });
assert(icon.ok && icon.value === false && TestIconFace.GetAlpha() === 1 && panelTextures() === 5,
    "An icon-only button keeps its normal texture and gets no panel");
assert(other.button(TestControl, fill, { font: "Kumi.ttf" }).ok && TestControlFace.GetAlpha() === 0,
    "An explicit text button uses the same shell and alpha primitives");
assert(other.restore().ok && TestControlFace.GetAlpha() === 1, "Restore the text button's original face");

const tinted = other.tint(TestDecoration, [0.4, 0.5, 0.6]);
const [tintedRed, , , tintAlpha] = TestDecoration.GetVertexColor();
assert(tinted.ok && tinted.value && tintedRed === 0.4 && tintAlpha === 1, "Tint native art while preserving vertex alpha");
TestDecoration.SetVertexColor(0.4, 0.5, 0.6, 0.35);
const tintRestored = other.restore();
const [restoredTint, , , restoredTintAlpha] = TestDecoration.GetVertexColor();
assert(tintRestored.ok && tintRestored.value && restoredTint === 0.8 && restoredTintAlpha === 0.35,
    "Restore only RGB when native state changes alpha");

TestDecoration.SetDesaturation(0.25);
const shaded = other.tint(TestDecoration, [0.35, 0.35, 0.35], true);
assert(shaded.ok && shaded.value && TestDecoration.GetDesaturation() === 1, "Desaturate native art with the owned vertex tint");
assert(other.restore().ok && TestDecoration.GetDesaturation() === 0.25, "Restore the stock amount of desaturation");
assert(other.tint(TestDecoration, [0.35, 0.35, 0.35], true).ok, "Shade again after releasing the art");
TestDecoration.SetDesaturation(0.4);
assert(other.restore().ok && TestDecoration.GetDesaturation() === 0.4, "Keep desaturation changed by another owner");

assert(other.fade(TestDecoration).ok && other.text(TestTitle, { font: "Kumi.ttf", color: [1, 1, 1, 1] }).ok,
    "Apply a fresh skin after restoration");
hidePaintReads(true);
const unavailable = other.restore();
assert(unavailable.ok && unavailable.value === false, "Retain the snapshots of temporarily unreadable regions");
hidePaintReads(false);
refuseFontRestore(true);
const rejectedFont = other.restore();
assert(rejectedFont.ok && rejectedFont.value === false, "A failed native font restore retains its original state");
refuseFontRestore(false);
const retried = other.restore();
const [retriedFont] = TestTitle.GetFont();
assert(retried.ok && retried.value && retriedFont === "Stock.ttf" && TestDecoration.GetAlpha() === 0.65,
    "Retry restores the original values and the intervening owner value");

hidePaintReads(true);
const unavailableInk = other.text(TestTitle, { color: [1, 1, 1, 1] });
assert(unavailableInk.ok && unavailableInk.value === false, "Report unreadable requested color without mutating font");
hidePaintReads(false);
let cornerCalls = 0;
const rounded = createNativeWindowSkin(runtime.scope(), () => {
    cornerCalls += 1;
    if (cornerCalls === 1) error("test a transient corner error");
    return undefined;
});
if (!rounded.ok) error(rounded.reason);
assert(rounded.value.panel(TestWindow, fill).ok, "Paint the existing square style");
const newStyle: NativeSkinSurface = { ...fill, radius: 4 };
assert(!rounded.value.panel(TestWindow, newStyle).ok, "Report a transient paint error");
assert(rounded.value.panel(TestWindow, newStyle).ok && cornerCalls === 2, "Retry an interrupted repaint at the same size");
print("Native window skin checked: lookup, cached chrome, ownership, combat, font and restoration");
const controlsScope = runtime.scope();
const controls = createNativeWindowSkin(controlsScope);
if (!controls.ok) error(controls.reason);
const close = { texture: "KumiClose.tga", color: [1, 1, 1], disabled: [0.4, 0.4, 0.4] } as const;
assert(other.fade(TestIconDisabledFace).ok, "A peer owns the disabled texture");
const blockedIcon = controls.value.iconButton(TestIcon, fill, close);
assert(blockedIcon.ok && !blockedIcon.value && TestIconFace.GetAlpha() === 1 && visibleGlyphs() === 0,
    "A blocked state texture leaves the original button visible");
assert(other.restore().ok && TestIconDisabledFace.GetAlpha() === 1, "Release the competing texture");
const skinIcon = controls.value.iconButton(TestIcon, fill, close);
assert(skinIcon.ok && skinIcon.value && visibleGlyphs() === 1 && TestIconFace.GetAlpha() === 0 && TestIconDisabledFace.GetAlpha() === 0,
    "Show the glyph and replace known state art, even when a pushed texture is absent");
const retainedGlyph = skinArt("KumiClose.tga");
assert(isNativeSkinTexture(TestIcon, retainedGlyph) && !isNativeSkinTexture(TestWindow, retainedGlyph)
    && !isNativeSkinTexture(TestIcon, TestIconFace), "Distinguish a retained glyph from native state art on its owner");
iconEvent("OnMouseDown");
assert(glyphAlpha() === 0.65, "A stock press gives feedback without another skin pass");
iconEvent("OnMouseUp");
assert(glyphAlpha() === 1, "The glyph returns to its normal appearance on release");
iconEvent("OnDisable");
assert(glyphRed() === 0.4, "A native disable event dims the glyph without another skin pass");
iconEvent("OnEnable");
assert(glyphRed() === 1, "The native enable event restores the active glyph");
assert(controls.value.text(TestSearch, { font: "Kumi.ttf", color: [1, 1, 1, 1] }).ok
    && TestSearch.GetText() === "Fixture label", "Style native edit text without writing the field's value");
hideIconAlpha(true);
const pendingIcon = controls.value.restore();
assert(pendingIcon.ok && !pendingIcon.value && visibleGlyphs() === 1,
    "Keep the glyph visible if its original face cannot be restored yet");
hideIconAlpha(false);
assert(controls.value.restore().ok && visibleGlyphs() === 0 && TestIconFace.GetAlpha() === 1 && TestIconDisabledFace.GetAlpha() === 1,
    "Restore native icon states and release the custom glyph");
controlsScope.dispose();
const chromeScope = runtime.scope();
const chrome = createNativeWindowSkin(chromeScope);
if (!chrome.ok) error(chrome.reason);
const buttonStyle = {
    normal: fill, pressed: { ...fill, opacity: 0.75 }, disabled: { ...fill, opacity: 0.5 }, selected: { ...fill, opacity: 0.9 },
    highlight: [0.2, 0.8, 0.6], label: { color: [1, 1, 1, 1] }, disabledLabel: { color: [0.4, 0.4, 0.4, 1] },
} as const;
const appliedChrome = chrome.value.control(TestChromeButton, buttonStyle, { keep: ["Icon"], arrow: "KumiDown.tga", label: true });
assert(appliedChrome.ok && appliedChrome.value && TestChromeFace.GetAlpha() === 0 && TestChromeIcon.GetAlpha() === 1,
    "Replace anonymous button art while keeping template-owned capability icons");
assert(isNativeSkinTexture(TestChromeButton, skinArt("KumiDown.tga")) && !isNativeSkinTexture(TestChromeButton, TestChromeIcon),
    "Only protect the skin's own dropdown arrow during a second art pass");
const [buttonFont] = TestChromeLabel.GetFont();
const [buttonInk] = TestChromeLabel.GetTextColor();
assert(buttonFont === "Stock.ttf" && buttonInk === 1, "Keep native label widths and color the named fallback text");
const beforePress = panelPaints();
chromeEvent("OnMouseDown");
assert(panelPaints() > beforePress, "A native press applies the themed pressed face");
chromeEvent("OnMouseUp");
const beforeOpen = panelPaints();
chromeDropdown(true);
assert(panelPaints() > beforeOpen, "A native dropdown keeps an active face while its menu is open");
const beforeClose = panelPaints();
chromeDropdown(false);
assert(panelPaints() > beforeClose, "Closing the menu restores its idle face");
const beforeResize = panelPaints();
resizeChromeButton(180);
assert(panelPaints() === beforeResize, "A native layout notification defers chrome writes");
chromeScope.scheduler.frames.step(true);
assert(panelPaints() > beforeResize, "Refit button chrome to the new width on the next frame");
chromeEvent("OnDisable");
const [disabledInk] = TestChromeLabel.GetTextColor();
assert(disabledInk === 0.4, "A disabled button uses muted ink");
chromeEvent("OnEnable");
const restoredChrome = chrome.value.restore();
const [originalButtonInk] = TestChromeLabel.GetTextColor();
assert(restoredChrome.ok && restoredChrome.value && TestChromeFace.GetAlpha() === 1 && originalButtonInk === 0.8,
    "Restore native art and label color when the borrowed control is released");
chromeScope.dispose();
const placementScope = runtime.scope();
const placementSkin = createNativeWindowSkin(placementScope);
if (!placementSkin.ok) error(placementSkin.reason);
const position = {
    width: 20, height: 20,
    anchor: { point: "TOPRIGHT", target: TestPublicWindow, relative: "TOPRIGHT", x: -12, y: -4 },
} as const;
const moved = placementSkin.value.place(TestPlacementControl, position);
const repeatedPlacement = placementSkin.value.place(TestPlacementControl, position);
assert(repeatedPlacement.ok && repeatedPlacement.value, "An unchanged full anchor keeps its lease");
declare function collectgarbage(this: void, action: "collect" | "stop" | "restart" | "count"): number;
collectgarbage("collect");
collectgarbage("stop");
const beforePlacement = collectgarbage("count");
for (let i = 0; i < 128; i++) placementSkin.value.place(TestPlacementControl, position);
const geometryGarbage = collectgarbage("count") - beforePlacement;
collectgarbage("restart");
assert(geometryGarbage < 64, "Stable placements skip snapshots, allocated KiB " + geometryGarbage);
const [, , , insetX, insetY] = TestPlacementControl.GetPoint();
assert(moved.ok && moved.value && insetX === -12 && insetY === -4 && TestPlacementControl.GetWidth() === 20,
    "Fit a borrowed control inside its window without changing its parent");
const competingPlacement = other.place(TestPlacementControl, position);
assert(competingPlacement.ok && !competingPlacement.value, "Another skin cannot take over a leased placement");
const rejectedPlacement = placementSkin.value.place(TestPlacementControl, { ...position, anchor: { ...position.anchor, x: -99 } });
const [, , , rolledBackX] = TestPlacementControl.GetPoint();
assert(!rejectedPlacement.ok && rolledBackX === -12 && TestPlacementControl.GetWidth() === 20,
    "Roll back a rejected anchor and keep the existing placement lease");
TestPlacementControl.SetPoint("TOPRIGHT", TestPublicWindow, "TOPRIGHT", -8, 2);
TestPlacementControl.SetSize(28, 24);
assert(placementSkin.value.place(TestPlacementControl, position).ok, "Reconcile a native layout update while the skin is active");
combat(true);
const lockedPlacement = placementSkin.value.restore();
assert(lockedPlacement.ok && !lockedPlacement.value && TestPlacementControl.GetWidth() === 20,
    "Defer changes on a protected control during combat");
combat(false);
const restoredPlacement = placementSkin.value.restore();
const [, , , nativeX, nativeY] = TestPlacementControl.GetPoint();
assert(restoredPlacement.ok && restoredPlacement.value && nativeX === -8 && nativeY === 2 &&
    TestPlacementControl.GetWidth() === 28 && TestPlacementControl.GetHeight() === 24, "Restore the latest native geometry");
const resizedSearch = placementSkin.value.place(TestPlacementControl, { height: 30 });
const [, , , resizedX, resizedY] = TestPlacementControl.GetPoint();
assert(resizedSearch.ok && resizedSearch.value && TestPlacementControl.GetWidth() === 28 &&
    TestPlacementControl.GetHeight() === 30 && resizedX === nativeX && resizedY === nativeY,
    "Resize only the search field height without changing its native placement");
TestPlacementControl.SetWidth(34);
const restoredSearch = placementSkin.value.restore();
assert(restoredSearch.ok && restoredSearch.value && TestPlacementControl.GetWidth() === 34 &&
    TestPlacementControl.GetHeight() === 24, "Restore the managed height only");
const mixedPlacement = placementSkin.value.place(TestPlacementControl, { width: 20, height: 30 });
assert(mixedPlacement.ok && mixedPlacement.value, "Lease dimensions independently");
TestPlacementControl.SetWidth(50);
const unchangedHeight = placementSkin.value.place(TestPlacementControl, { height: 30 });
TestPlacementControl.SetWidth(20);
const restoredHeight = placementSkin.value.restore();
assert(unchangedHeight.ok && unchangedHeight.value && restoredHeight.ok && restoredHeight.value
    && TestPlacementControl.GetWidth() === 20 && TestPlacementControl.GetHeight() === 24,
    "Release an externally modified dimension even when a remaining dimension needs no write");
placementScope.dispose();
const headerScope = runtime.scope();
const header = createNativeWindowSkin(headerScope);
if (!header.ok) error(header.reason);
const top = { point: "TOPLEFT", target: TestPublicWindow, relative: "TOPLEFT", x: 4, y: -64 } as const;
const bottom = { point: "BOTTOMLEFT", target: TestPublicWindow, relative: "BOTTOMLEFT", x: 4 } as const;
const repeated = header.value.place(TestPlacementControl, { anchors: [top, top] });
assert(repeated.ok && !repeated.value && TestPlacementControl.GetNumPoints() === 1,
    "Reject repeated anchor points before changing the native region");
const requestedAnchors = [top, bottom];
const paired = header.value.place(TestPlacementControl, { anchors: requestedAnchors });
assert(paired.ok && paired.value && TestPlacementControl.GetNumPoints() === 2, "Keep both anchors of a native pane");
requestedAnchors.push(top);
const shown = header.value.caption(TestPlacementControl, "Character", { font: "Kumi.ttf" });
assert(shown.ok && shown.value && captionRegion().IsShown() && captionRegion().GetText() === "Character", "Paint a passive caption");
const paintedAgain = header.value.caption(TestPlacementControl, "Reputation", { font: "Kumi.ttf" });
assert(paintedAgain.ok && paintedAgain.value && captionCount() === 1 && captionRegion().GetText() === "Reputation",
    "Update a caption without allocating another region");
const headerRestored = header.value.restore();
const [restoredAnchor] = TestPlacementControl.GetPoint();
assert(headerRestored.ok && headerRestored.value && !captionRegion().IsShown()
    && restoredAnchor === "TOPRIGHT" && TestPlacementControl.GetNumPoints() === 1, "Restore the pane and hide its caption");
headerScope.dispose();
const pointScope = runtime.scope();
const pointSkin = createNativeWindowSkin(pointScope);
if (!pointSkin.ok) error(pointSkin.reason);
TestPlacementControl.SetPoint("BOTTOMLEFT", TestPublicWindow, "BOTTOMLEFT", 4, 8);
const topOnly = { existingAnchor: { point: "TOPRIGHT", target: TestPublicWindow, relative: "TOPRIGHT", y: -96 } } as const;
const movedPoint = pointSkin.value.place(TestPlacementControl, topOnly);
assert(movedPoint.ok && movedPoint.value && TestPlacementControl.GetNumPoints() === 2, "Replace one existing point");
TestPlacementControl.SetPoint("BOTTOMLEFT", TestPublicWindow, "BOTTOMLEFT", 4, 31);
assert(pointSkin.value.place(TestPlacementControl, topOnly).ok, "Keep the point lease when Blizzard moves another point");
const pointRestored = pointSkin.value.restore();
const [, , , , restoredTop] = TestPlacementControl.GetPoint(1);
const [, , , , retainedBottom] = TestPlacementControl.GetPoint(2);
assert(pointRestored.ok && pointRestored.value && restoredTop === nativeY && retainedBottom === 31,
    "Restore only the leased point after Blizzard changes its other points");
pointScope.dispose();
const panelScope = runtime.scope();
const panelSkin = createNativeWindowSkin(panelScope);
if (!panelSkin.ok) error(panelSkin.reason);
const managedSize = { width: 632, managedPanel: true } as const;
combat(true);
const lockedPanel = panelSkin.value.place(TestManagedPanel, managedSize);
assert(lockedPanel.ok && !lockedPanel.value && TestManagedPanel.GetWidth() === 338 && panelLayoutUpdates() === 0,
    "Keep native managed-panel geometry in combat");
combat(false);
const expandedPanel = panelSkin.value.place(TestManagedPanel, managedSize);
assert(expandedPanel.ok && expandedPanel.value && TestManagedPanel.GetWidth() === 632 && panelLayoutUpdates() === 1,
    "Reflow visible managed panels once after resizing");
assert(panelSkin.value.place(TestManagedPanel, managedSize).ok && panelLayoutUpdates() === 1,
    "Keep an unchanged managed panel in place");
combat(true);
const heldPanel = panelSkin.value.restore();
assert(heldPanel.ok && !heldPanel.value && TestManagedPanel.GetWidth() === 632 && panelLayoutUpdates() === 1,
    "Defer restoring a resized managed panel during combat");
combat(false);
const restoredPanel = panelSkin.value.restore();
assert(restoredPanel.ok && restoredPanel.value && TestManagedPanel.GetWidth() === 338 && panelLayoutUpdates() === 2,
    "Reflow after returning the managed panel to its original width");
TestManagedPanel.Hide();
assert(panelSkin.value.place(TestManagedPanel, managedSize).ok && TestManagedPanel.GetWidth() === 632 && panelLayoutUpdates() === 2,
    "Let the next native ShowUIPanel lay out a hidden panel");
assert(panelSkin.value.restore().ok && TestManagedPanel.GetWidth() === 338, "Restore a hidden panel without reflow");
TestManagedPanel.Show();
failNextPanelLayout();
assert(!panelSkin.value.place(TestManagedPanel, managedSize).ok, "Surface a failed panel reflow");
assert(panelSkin.value.place(TestManagedPanel, managedSize).ok && panelLayoutUpdates() === 3, "Retry reflow after geometry was applied");
failNextPanelLayout();
assert(!panelSkin.value.restore().ok, "Surface a failed restore reflow");
assert(panelSkin.value.restore().ok && TestManagedPanel.GetWidth() === 338 && panelLayoutUpdates() === 4,
    "Retry reflow after the original geometry was restored");
const folded = { width: 414, height: 598, managedPanel: "deferReflow" } as const;
const expanded = { width: 650, height: 598, managedPanel: "deferReflow" } as const;
combat(true);
const protectedPanel = panelSkin.value.place(TestPlacementControl, folded);
assert(protectedPanel.ok && !protectedPanel.value, "Protected controls still wait for combat to end");
const firstOpen = panelSkin.value.place(TestManagedPanel, folded);
assert(firstOpen.ok && firstOpen.value && TestManagedPanel.GetWidth() === 414 && TestManagedPanel.GetHeight() === 598,
    "Apply equipment geometry when first opened in combat");
TestManagedPanel.Hide();
TestManagedPanel.Show();
const reopened = panelSkin.value.place(TestManagedPanel, folded);
const toggled = panelSkin.value.place(TestManagedPanel, expanded);
assert(reopened.ok && reopened.value && toggled.ok && toggled.value && TestManagedPanel.GetWidth() === 650 && panelLayoutUpdates() === 4,
    "Preserve the pending reflow across reopening and toggling the sidebar");
combat(false);
const settled = panelSkin.value.place(TestManagedPanel, expanded);
assert(settled.ok && settled.value && panelLayoutUpdates() === 5, "Reflow on the first retry even with an unchanged width");
assert(panelSkin.value.place(TestManagedPanel, expanded).ok && panelLayoutUpdates() === 5, "Consume pending reflow once");
const reverted = panelSkin.value.restore();
assert(reverted.ok && reverted.value && TestManagedPanel.GetWidth() === 338 && TestManagedPanel.GetHeight() === 424 &&
    panelLayoutUpdates() === 6, "Return the original size after in-combat layout changes");
panelScope.dispose();
print("native-window-skin: first shell painted in " + String(Math.round(coldMs * 100) / 100) + " ms, "
    + String(coldTextures) + " retained textures");
