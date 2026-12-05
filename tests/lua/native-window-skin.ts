import { createRuntime } from "../../src/runtime";
import type { Button, FontString, Frame, Texture } from "../../wow/frames";
import { createNativeWindowSkin, readNativeSkinRegion, type NativeSkinSurface } from "../../wow/native-window-skin";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function combat(this: void, locked: boolean): void;
declare function fireRegen(this: void): void;
declare function panelPaints(this: void): number;
declare function panelTextures(this: void): number;
declare function markSecret(this: void, frame: Frame): void;
declare function blockHeader(this: void, blocked: boolean): void;
declare function hidePaintReads(this: void, hidden: boolean): void;
declare function refuseFontRestore(this: void, refused: boolean): void;
declare const TestWindow: Frame;
declare const TestPublicWindow: Frame;
declare const TestDecoration: Texture;
declare const TestTitle: FontString;
declare const TestPublicDecoration: Texture;
declare const TestControl: Button;
declare const TestControlFace: Texture;
declare const TestIcon: Button;
declare const TestIconFace: Texture;

loadstring(`
    local locked, regen, paints, textures = false, nil, 0, 0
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
    function methods:IsObjectType(kind) return self.kind == kind or self.kind == "Button" and kind == "Frame" end
    function methods:GetParent() return self.parent end
    function methods:GetWidth() return 240 end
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
    function methods:GetNormalTexture() return self.normal end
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
        return region("Texture", self)
    end
    function methods:SetColorTexture() writable(self); paints = paints + 1 end
    function methods:ClearAllPoints() end
    function methods:SetPoint() end
    function methods:SetSize() end
    function methods:Show() writable(self); self.shown = true end
    function methods:Hide() writable(self); self.shown = false end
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
    function markSecret(frame) frame.Secret = secret end
    function blockHeader(value) TestWindow.Header.forbidden = value end
    function hidePaintReads(value)
        TestDecoration.alphaHidden = value
        TestTitle.textHidden = value
    end
    function refuseFontRestore(value) TestTitle.refuseFont = value end
    TestWindow = region("Frame", nil, true)
    TestDecoration = region("Texture", TestWindow)
    TestTitle = region("FontString", TestWindow)
    TestWindow.Border = TestDecoration
    TestWindow.Header = region("Frame", TestWindow)
    TestWindow.Header.Text = TestTitle
    TestPublicWindow = region("Frame", nil, false)
    TestPublicDecoration = region("Texture", TestPublicWindow)
    TestControl = region("Button", TestPublicWindow)
    TestControlFace = region("Texture", TestControl)
    TestControl.normal = TestControlFace
    TestControl.label = region("FontString", TestControl)
    TestIcon = region("Button", TestPublicWindow)
    TestIconFace = region("Texture", TestIcon)
    TestIcon.normal = TestIconFace
`)();

function assert(this: void, condition: boolean, problem: string) {
    if (!condition) error(problem);
}

const runtime = createRuntime(() => () => {});
const scope = runtime.scope();
const created = createNativeWindowSkin(scope);
if (!created.ok) error(created.reason);
const skin = created.value;
const fill: NativeSkinSurface = { fill: [0.08, 0.1, 0.12], border: [0.2, 0.4, 0.4] };

assert(readNativeSkinRegion("Frame", "TestWindow") === TestWindow, "Read the documented native global");
assert(readNativeSkinRegion("FontString", "Header.Text", TestWindow) === TestTitle, "Read a nested native region");
assert(readNativeSkinRegion("Texture", "Header.Text", TestWindow) === undefined, "Reject a region of the wrong type");
markSecret(TestWindow);
assert(readNativeSkinRegion("Frame", "Secret.Widget", TestWindow) === undefined, "Do not inspect secret fields");
blockHeader(true);
assert(readNativeSkinRegion("FontString", "Header.Text", TestWindow) === undefined, "Do not read an accessible descendant through a forbidden frame");
blockHeader(false);

assert(skin.panel(TestWindow, fill).ok && skin.fade(TestDecoration).ok, "Paint the owned chrome and mute the selected decoration");
assert(TestDecoration.GetAlpha() === 0 && panelPaints() === 5 && panelTextures() === 5, "Chrome uses a fill and four native pixel edges");
assert(skin.panel(TestWindow, fill).ok && panelPaints() === 5, "Repeated paint of a stable panel is a no-op");
assert(skin.text(TestTitle, { font: "Kumi.ttf", scale: 1.1, color: [1, 1, 1, 1] }).ok, "Style a confirmed title");
assert(skin.text(TestTitle, { font: "Kumi.ttf", scale: 1.1 }).ok, "Repeat the font scale without compounding");
const [reskinnedFont, reskinnedSize] = TestTitle.GetFont();
assert(reskinnedFont === "Kumi.ttf" && reskinnedSize === 15, "Apply the scale to the original height");

const peer = createNativeWindowSkin(runtime.scope());
if (!peer.ok) error(peer.reason);
const claimed = peer.value.panel(TestWindow, fill);
assert(claimed.ok && claimed.value === false, "A competing skin cannot allocate another shell over the same frame");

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
