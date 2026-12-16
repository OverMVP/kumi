-- Minimal WoW API mock: enough to build UIKit frames and fire scripts.
local Object = {}
-- Texture methods a frame does not have (strict mode): Kit.SetColor on an icon frame (not its texture) failed in game
-- only (review 291).
local REGION_KINDS = { Texture = true, MaskTexture = true, Line = true, FontString = true }
local TEXT_KINDS = { FontString = true, EditBox = true, MessageFrame = true, ScrollingMessageFrame = true,
    SimpleHTML = true }
local ONLY_ON = { SetVertexColor = REGION_KINDS, SetColorTexture = REGION_KINDS, SetTexCoord = REGION_KINDS,
    SetDesaturated = REGION_KINDS, SetTextColor = TEXT_KINDS, SetTextHeight = { FontString = true },
    GetTextInsets = { EditBox = true }, SetTextInsets = { EditBox = true },
    GetJustifyH = { FontString = true }, SetValue = { Slider = true, StatusBar = true } }
Object.__index = function(self, key)
    if MOCK_STRICT_METHODS and ONLY_ON[key] and not ONLY_ON[key][rawget(self, "_kind")] then return nil end
    local v = rawget(Object, key)
    if v ~= nil then return v end
    if type(key) ~= "string" or not key:match("^[A-Z]") or key:match("^OD") or key:match("^MET") then return nil end
    -- Strict (V4): only the game's own widget methods (strict_methods.txt) answer; anything else is nil, as in the game.
    if MOCK_STRICT_METHODS and not MOCK_STRICT_METHODS[key] then return nil end
    -- Looking up a method is not a call. Count only invocations.
    return function() MOCK_UNKNOWN[key] = (MOCK_UNKNOWN[key] or 0) + 1 end
end
MOCK_UNKNOWN = {}
function Object:IsRectValid()
    local x, y, w, h = self:GetRect()
    return x ~= nil and y ~= nil and w ~= nil and h ~= nil and w > 0 and h > 0
end
function Object:RegisterForDrag(...) self._dragButtons = { ... } end
function Object:SetClampedToScreen(value) self._clamped = value end
function Object:SetIgnoreParentScale(value) self._ignoreParentScale = value end
function Object:CanPropagateMouseClicks() return self._propagateMouseClicks == true end
function Object:SetPropagateMouseClicks(value) self._propagateMouseClicks = value end
function Object:HasAccessConstraints() return self._accessConstraints == true end
function Object:SetShadowColor(...) self._shadowColor = { ... } end
function Object:SetGradient(...) self._gradient = { ... } end
function Object:SetSwipeColor(...) self._swipeColor = { ... } end
function Object:SetSwipeTexture(...) self._swipeTexture = { ... } end
function Object:SetCountdownFormatter(value) self._countdownFormatter = value end
function Object:SetAutoFocus(value) self._autoFocus = value end
function Object:SetDrawSwipe(value) self._drawSwipe = value end
function Object:SetDrawBling(value) self._drawBling = value end
function Object:SetDrawEdge(value) self._drawEdge = value end
function Object:SetFlipBookColumns(value) self._flipBookColumns = value end
function Object:SetFlipBookFrames(value) self._flipBookFrames = value end
function Object:SetFlipBookRows(value) self._flipBookRows = value end
function Object:SetHideCountdownNumbers(value) self._hideCountdownNumbers = value end
function Object:SetHorizTile(value) self._horizTile = value end
function Object:SetJustifyV(value) self._justifyV = value end
function Object:SetMaxLetters(value) self._maxLetters = value end
function Object:SetNonSpaceWrap(value) self._nonSpaceWrap = value end
function Object:SetObeyStepOnDrag(value) self._obeyStepOnDrag = value end
function Object:SetOrientation(value) self._orientation = value end
function Object:SetValueStep(value) self._valueStep = value end
function Object:SetVertTile(value) self._vertTile = value end
function Object:SetShadowOffset(x, y) self._shadowOffset = { x, y } end
function Object:SetSnapToPixelGrid(value) self._snapToPixelGrid = value end
function Object:SetTexelSnappingBias(value) self._texelBias = value end
function Object:SetTextureSliceMargins(...) self._sliceMargins = { ... } end
function Object:SetTextureSliceMode(mode) self._sliceMode = mode end
MOCK_TIMERS = {}
MOCK_EVENT_FRAMES = {}

-- Asset imports use canonical Core artwork when its emitted bytes match, otherwise a generated texture.
function MOCK_MatchesGeneratedArtwork(texture, sourcePath)
    local path = texture and texture:GetTexture()
    local asset = type(path) == "string" and path:match("^Interface\\AddOns\\[^\\]+\\(KumiGenerated\\Assets\\[0-9a-f]+%.tga)$")
    local canonical = type(path) == "string" and path:match("^Interface\\AddOns\\[^\\]+\\(Assets\\.+%.tga)$")
    if not asset and not canonical then return false end
    local function Bytes(filePath)
        local file = assert(io.open(filePath, "rb"))
        local bytes = file:read("*a")
        file:close()
        return bytes
    end
    local generated = os.getenv("KUMI_SMOKE_LUA_ROOT") or "build/lua"
    local actual = canonical and canonical:gsub("\\", "/") or (generated .. "/" .. asset:gsub("\\", "/"))
    return Bytes(actual) == Bytes(sourcePath)
end

local function New(kind, parent)
    local o = setmetatable({ _kind = kind, _w = 0, _h = 0, _shown = true, _scripts = {}, _enabled = true,
        _points = {}, _children = {}, _text = "" }, Object)
    o._parent = parent
    return o
end

function Object:GetObjectType() return self._kind end
function Object:IsForbidden() return false end
-- Ordinary mock regions are unprotected; fixtures override this for secure frames.
function Object:IsProtected() return false, false end
function Object:SetID(id) self._id = id end
function Object:IsObjectType(kind) return self._kind == kind end
function Object:SetSize(w, h) self:SetWidth(w); self:SetHeight(h) end
function Object:SetWidth(w)
    assert(type(w) == "number", "SetWidth expects number, got " .. tostring(w))
    local changed = w ~= self._w
    self._w = w
    if changed then self:_Fire("OnSizeChanged", self._w, self._h) end
end
function Object:SetHeight(h)
    assert(type(h) == "number", "SetHeight expects number, got " .. tostring(h))
    local changed = h ~= self._h
    self._h = h
    if changed then self:_Fire("OnSizeChanged", self._w, self._h) end
end
function Object:GetWidth() return self._w end
function Object:GetHeight() return self._h end
function Object:GetSize() return self._w, self._h end
local REGION_POINTS = { TOPLEFT = true, TOP = true, TOPRIGHT = true, LEFT = true, CENTER = true, RIGHT = true,
    BOTTOMLEFT = true, BOTTOM = true, BOTTOMRIGHT = true }
function Object:SetPoint(point, rel, relPoint, x, y)
    assert(type(point) == "string", "SetPoint point must be string")
    -- As the client (2026-11-22: "" from a JS-truthy fallback reached SetPoint in game only): a point name it knows.
    if not REGION_POINTS[point] then error(self._kind .. ":SetPoint(): Invalid region point", 2) end
    if type(relPoint) == "string" and not REGION_POINTS[relPoint] then error(self._kind .. ":SetPoint(): Invalid relative point", 2) end
    -- As the game: a point set again replaces its anchor (review 224: tentacles move their limbs every frame).
    for index, existing in ipairs(self._points) do
        if existing[1] == point then
            self._points[index] = { point, rel, relPoint, x, y }
            return
        end
    end
    self._points[#self._points + 1] = { point, rel, relPoint, x, y }
end
function Object:ClearAllPoints() self._points = {} end
function Object:SetAllPoints() end
function Object:Show() self._shown = true; self:_Fire("OnShow") end
function Object:Hide() self._shown = false; self:_Fire("OnHide") end
function Object:SetShown(v) if v then self:Show() else self:Hide() end end
function Object:IsShown() return self._shown end
function Object:IsVisible() return self._shown end
-- PV7 (2026-10-15): as the client - a frame's new strata goes down to every frame it holds (a frame moved from UIParent
-- into a DIALOG window draws there whole); a strata it has already changes nothing (a HIGH set inside it stays HIGH).
local function SpreadStrata(frame, strata, depth)
    if depth > 40 then return end
    for _, child in ipairs(frame._children or {}) do
        child._strata = strata
        SpreadStrata(child, strata, depth + 1)
    end
end
local function NewStrata(frame, strata)
    if not strata or frame._strata == strata then return end
    frame._strata = strata
    if MOCK_LEVELS then SpreadStrata(frame, strata, 0) end
end
function Object:SetParent(p)
    local old = self._parent
    if old and type(old) == "table" and old._children then
        for i, c in ipairs(old._children) do if c == self then table.remove(old._children, i) break end end
    end
    self._parent = p
    if p and type(p) == "table" and p._children then table.insert(p._children, self) end
    -- MOCK_LEVELS: as the client - a frame moved goes one level over its new parent and takes its strata (the frames it
    -- holds with it, PV7); they keep their levels.
    if MOCK_LEVELS and type(p) == "table" and p.GetFrameLevel then
        self._level = p:GetFrameLevel() + 1
        NewStrata(self, p:GetFrameStrata())
    end
end
function Object:GetParent() return self._parent end
-- (Frames with an OnUpdate, for MOCK_Frame: one frame of the client's.)
MOCK_UPDATING = setmetatable({}, { __mode = "k" })
function Object:SetScript(name, fn)
    self._scripts[name] = fn and { fn } or nil
    if name == "OnUpdate" then MOCK_UPDATING[self] = fn and true or nil end
end
-- MOCK_Frame([elapsed]): one frame for the kit's watchers (Kit.Watch) - each shown one's OnUpdate once. (Other frames'
-- OnUpdates - animation drivers - are left alone: the tests drive those themselves.)
function MOCK_Frame(elapsed)
    local list = {}
    for frame in pairs(MOCK_UPDATING) do if frame.metWatch then list[#list + 1] = frame end end
    for _, frame in ipairs(list) do
        local fn = frame:GetScript("OnUpdate")
        if fn and frame:IsVisible() then fn(frame, elapsed or 0.016) end
    end
end
function Object:RegisterEvent(event)
    self._events = self._events or {}
    self._events[event] = true
    if self._units then self._units[event] = nil end
    MOCK_EVENT_FRAMES[#MOCK_EVENT_FRAMES + 1] = self
    return true
end
function Object:RegisterUnitEvent(event, ...)
    self:RegisterEvent(event)
    self._units = self._units or {}
    self._units[event] = { ... }
    return true
end
function Object:UnregisterEvent(event)
    if not self._events then return false end
    local registered = self._events[event] == true
    self._events[event] = nil
    if self._units then self._units[event] = nil end
    return registered
end
function Object:UnregisterAllEvents() self._events = {}; self._units = nil end
function Object:IsEventRegistered(event) return self._events ~= nil and self._events[event] == true end
function Object:GetScript(name) return self._scripts[name] and self._scripts[name][1] end
-- As the game: a region (font string, texture) has no scripts (review 146: a label added to a settings stack broke the
-- page in game, the mock took it).
local NO_SCRIPTS = { FontString = true, Texture = true, MaskTexture = true, Line = true }
function Object:HookScript(name, fn)
    if NO_SCRIPTS[self._kind] then
        error("FontString:HookScript(): Cannot assign script handler for '" .. tostring(name) .. "' (script type not supported by this object)", 2)
    end
    self._scripts[name] = self._scripts[name] or {}
    table.insert(self._scripts[name], fn)
end
function Object:HasScript(name) return true end
function Object:_Fire(name, ...)
    local list = self._scripts[name]
    if not list then return end
    for _, fn in ipairs(list) do fn(self, ...) end
end
function Object:Click()
    local checkButton = self._kind == "CheckButton"
    if checkButton and not self:IsEnabled() then return end
    self:_Fire("OnMouseDown")
    self:_Fire("OnMouseUp")
    if checkButton then self:SetChecked(not self:GetChecked()) end
    self:_Fire("OnClick", "LeftButton")
end
function Object:Enable() self._enabled = true; self:_Fire("OnEnable") end
function Object:Disable() self._enabled = false; self:_Fire("OnDisable") end
function Object:SetEnabled(v) if v then self:Enable() else self:Disable() end end
function Object:IsEnabled() return self._enabled end
function Object:SetText(t)
    self._text = t == nil and "" or tostring(t)
    if self._kind == "Button" and self._fs then self._fs:SetText(self._text) end
    if self._kind == "EditBox" then self:_Fire("OnTextChanged", false) end
end
function Object:GetText() return self._text end
function Object:SetTextInsets(left, right, top, bottom) self._textInsets = { left, right, top, bottom } end
function Object:GetTextInsets()
    local insets = self._textInsets
    if insets then return insets[1], insets[2], insets[3], insets[4] end
    return 0, 0, 0, 0
end
-- (A character a letter, as the game: UTF-8 continuation bytes do not count - Russian is not twice as wide. An inline
-- texture or atlas, "|Tpath:height:width...|t" / "|A:atlas:height:width...|a", is laid out as the game does, not as its
-- markup's letters: as wide as its width, or its height (0: the line's 14); a width with a height of 0 is so many line
-- heights - "|Tx:0:4|t" is 56 wide, the user's screenshot of R2-8.)
local function InlineWidth(body)
    local fields = {}
    for field in (body .. ":"):gmatch("([^:]*):") do fields[#fields + 1] = field end
    local first = fields[1] == "" and 2 or 1 -- ("|A:atlas" has a colon before the name)
    local height, width = tonumber(fields[first + 1]) or 0, tonumber(fields[first + 2]) or 0
    if width > 0 then return height > 0 and width or width * 14 end
    return height > 0 and height or 14
end
-- (bytes: every byte a letter - the height's count, as it was.)
local function TextWidth(text, bytes)
    local extra = 0
    text = (text or ""):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
        :gsub("|T(.-)|t", function(body) extra = extra + InlineWidth(body) return "" end)
        :gsub("|A(.-)|a", function(body) extra = extra + InlineWidth(body) return "" end)
    return #(bytes and text or text:gsub("[\128-\191]", "")) * 7 + extra
end
function Object:GetUnboundedStringWidthForText(text) return TextWidth(text) * self:GetTextScale() end
function Object:GetTextScale() return self._textScale or 1 end
function Object:SetTextScale(scale) self._textScale = scale end
function Object:GetStringWidth() return self:GetUnboundedStringWidthForText(self._text) end
function Object:GetUnboundedStringWidth() return self:GetStringWidth() end -- (the whole text, never wrapped)
function Object:GetStringHeight()
    local w = self._w > 0 and self._w or 1e9
    local lines = math.max(1, math.ceil(TextWidth(self._text, true) / w))
    local _, breaks = (self._text or ""):gsub("\n", "")
    return (lines + breaks) * 14
end
function Object:SetFontObject(f) self._font = f; self._fontObjectSet = true end
function Object:SetWordWrap(enabled)
    if self._kind == "FontString" then self._wordWrap = enabled end
end
function Object:CanWordWrap() return self._wordWrap ~= false end
function Object:SetSpacing(spacing) self._spacing = spacing end
function Object:GetSpacing() return self._spacing or 0 end
function Object:SetMaxLines(lines)
    if self._kind == "FontString" then self._maxLines = lines end
end
function Object:SetValue(v, treatAsMouseEvent)
    local old = self._value
    self._value = v
    -- Explicit false is a native Slider update. Omitted flags still simulate a drag in older fixtures.
    if old ~= v then self:_Fire("OnValueChanged", v, self._kind ~= "Slider" or treatAsMouseEvent ~= false) end
end
function Object:GetValue() return self._value or 0 end
function Object:SetMinMaxValues(a, b) self._min, self._max = a, b end
function Object:SetThumbTexture(t) self._thumb = t end
-- Regions are remembered for GetRegions.
local function Region(parent, kind)
    local region = New(kind, parent)
    parent._regions = parent._regions or {}
    parent._regions[#parent._regions + 1] = region
    return region
end
function Object:CreateTexture(name, layer, _, sublevel)
    local texture = Region(self, "Texture")
    texture._layer, texture._sublevel = layer, sublevel
    return texture
end
function Object:CreateMaskTexture() return New("MaskTexture", self) end
function Object:CreateLine() return New("Line", self) end
function Object:CreateFontString() return Region(self, "FontString") end
-- (A chat window's input tells EventRegistry of its focus, as Blizzard's ChatFrameEditBoxMixin - 2026-10-22: the InterfaceMode chat
-- listens there, never with a hook on the game's input.)
local function ChatInput(self) return type(self._name) == "string" and self._name:match("^ChatFrame%d+EditBox$") ~= nil end
function Object:SetFocus()
    self._focus = true
    self:_Fire("OnEditFocusGained")
    if ChatInput(self) then EventRegistry:TriggerEvent("ChatFrame.OnEditBoxFocusGained", self) end
end
function Object:ClearFocus()
    self._focus = nil
    self:_Fire("OnEditFocusLost")
    if ChatInput(self) then EventRegistry:TriggerEvent("ChatFrame.OnEditBoxFocusLost", self) end
end
-- The game's EventRegistry (a CallbackRegistry): callbacks by event and owner, each called with its owner first.
EventRegistry = { callbacks = {} }
function EventRegistry:RegisterCallback(event, fn, owner)
    self.callbacks[event] = self.callbacks[event] or {}
    self.callbacks[event][owner or fn] = { fn = fn, owner = owner }
end
function EventRegistry:UnregisterCallback(event, owner)
    if self.callbacks[event] then self.callbacks[event][owner] = nil end
end
function EventRegistry:TriggerEvent(event, ...)
    for _, entry in pairs(self.callbacks[event] or {}) do entry.fn(entry.owner, ...) end
end
function Object:GetEffectiveScale() return 1 end
-- Own scale is kept (layout maths reads it); the effective scale stays 1.
function Object:SetScale(scale) self._scale = scale end
function Object:SetClampRectInsets(l, r, t, b) self._clamp = { l, r, t, b } end
function Object:GetClampRectInsets() local c = self._clamp or { 0, 0, 0, 0 }; return c[1], c[2], c[3], c[4] end
function Object:GetScale() return self._scale or 1 end
function Object:SetBackdrop(b) self._backdrop = b end
function Object:IsMouseOver() return false end

-- MOCK_LEVELS (PV4, 2026-10-15; on unless a test turns it off): frame levels and strata as the client gives them - a
-- frame made one level over its parent in its strata, one of no parent at 0 in MEDIUM (off: level 1, no strata).
MOCK_LEVELS = true
function CreateFrame(kind, name, parent, template)
    local f = New(kind, parent)
    if parent and type(parent) == "table" and parent._children then table.insert(parent._children, f) end
    if MOCK_LEVELS then
        local p = type(parent) == "table" and parent.GetFrameLevel and parent or nil
        f._level = p and p:GetFrameLevel() + 1 or 0
        f._strata = p and p:GetFrameStrata() or "MEDIUM"
    end
    if name then
        f._name = name
        _G[name] = f
    end
    if type(template) == "string" and template:find("Secure") then
        function f:IsProtected() return true, true end
        function f:HasAnyForbiddenAspects() return false end
        if template:find("SecureHandlerStateTemplate") then
            f:SetScript("OnAttributeChanged", SecureHandler_StateOnAttributeChanged)
        end
    end
    if kind == "CheckButton" then
        function f:SetChecked(checked) self._checked = checked == true end
        function f:GetChecked() return self._checked == true end
    end
    if kind == "DropdownButton" and template == "WowStyle1DropdownTemplate" then
        function f:SetupMenu(generate)
            self._menuGenerator = generate
            self._menu = nil
        end
        function f:SetDefaultText(text) self:SetText(text) end
        function f:GenerateMenu()
            local options = {}
            local menu = {}
            function menu:CreateTitle(label)
                local title = { label = label, title = true }
                options[#options + 1] = title
                return title
            end
            function menu:CreateRadio(label, selected, select)
                local option = { label = label, selected = selected, select = select }
                options[#options + 1] = option
                return option
            end
            if self._menuGenerator then self._menuGenerator(self, menu) end
            self._menu = options
        end
    end
    if template and template:find("BackdropTemplate") then
        f.SetBackdropColor = function() end
        f.SetBackdropBorderColor = function() end
    end
    return f
end
function CreateFont(name)
    local f = New("Font")
    _G[name] = f
    return f
end
UIParent = CreateFrame("Frame", "UIParent")
UIParent._w, UIParent._h = 1920, 1080
WorldFrame = UIParent
function GetLocale() return MOCK_LOCALE or "enUS" end
function AbbreviateNumbers(value) return tostring(value) end
function GetScreenWidth() return 1920 end
function GetScreenHeight() return 1080 end
function GetPhysicalScreenSize() return 1920, 1080 end
function IsControlKeyDown() return false end
-- A value a test puts in MOCK_SECRETS counts as secret (files keep their own local copy of this function).
MOCK_SECRETS = {}
function issecretvalue(value) return value ~= nil and MOCK_SECRETS[value] == true end
C_Timer = { After = function(_, fn) table.insert(MOCK_TIMERS, fn) end, NewTicker = function() return { Cancel = function() end } end, NewTimer = function(_, fn) table.insert(MOCK_TIMERS, fn); return { Cancel = function() end } end }
function MOCK_StepTimers(advanceFrame)
    local list = MOCK_TIMERS
    if #list == 0 then return false end
    -- Timer batches run on successive frames even when a fixture overrides GetTime.
    if advanceFrame and MOCK_FRAME_TIME ~= nil then MOCK_FRAME_TIME = MOCK_FRAME_TIME + 1 / 60 end
    MOCK_TIMERS = {}
    for _, fn in ipairs(list) do fn() end
    return true
end
function MOCK_RunTimers(advanceFrame)
    for _ = 1, 20 do
        if not MOCK_StepTimers(advanceFrame) then return end
    end
end
Enum = { UITextureSliceMode = { Stretched = 0, Tiled = 1 }, ForbiddenAspect = { UntrustedLayoutScriptExecution = 8 } }
AnchorUtil = {
    FlowDirection = { Right = 1, Down = 2, Left = 3, Up = 4 },
    FlowLayoutAxis = { Horizontal = 1 },
}
UISpecialFrames = {}
RAID_CLASS_COLORS = {}
STANDARD_TEXT_FONT = "Fonts\\FRIZQT__.TTF"
ScrollUtil = { InitScrollFrameWithScrollBar = function() end, InitScrollBoxListWithScrollBar = function() end,
    AddManagedScrollBarVisibilityBehavior = function() return {} end }
-- Frame pool: frames on the given parent, active list for EnumerateActive (no reuse).
function CreateFramePool(frameType, parent, template)
    local active = {}
    return {
        Acquire = function()
            local frame = CreateFrame(frameType or "Frame", nil, parent, template)
            active[#active + 1] = frame
            return frame, true
        end,
        ReleaseAll = function() for index = #active, 1, -1 do active[index]:Hide(); active[index] = nil end end,
        EnumerateActive = function() local index = 0; return function() index = index + 1; return active[index] end end,
    }
end
function CreateObjectPool(create) return { Acquire = function() return create(), true end, ReleaseAll = function() end } end
function CreateTexturePool() return { Acquire = function() return New("Texture"), true end, ReleaseAll = function() end } end
ColorPickerFrame = New("Frame", UIParent)
ColorPickerFrame.SetupColorPickerAndShow = function(_, info) MOCK_PICKER = info end
ColorPickerFrame.GetColorRGB = function() return 0.1, 0.2, 0.3 end
KumiUI = { ID = "KumiUI", NAME = "KumiUI", MEDIA = "Interface\\AddOns\\KumiUI\\Assets\\",
    CHAT_PREFIX = "|cffe8923a[KumiUI]|r ", BINDING_TOGGLE_UI_MODE = "KUMIUI_TOGGLE_UI_MODE",
    SV = { profile = "KumiUIDB", runs = "KumiUIRunDB", debug = "KumiUIDebugLog",
        legacy = { name = "MET", profile = {}, runs = {}, debug = {}, bresMacro = "MET BRes",
            macros = { mouseFocus = {}, targetFocus = {}, kick = {} } } },
    SLASH = "ku" }
function KumiUI.SlashCommand() return KumiUI.SLASH end
-- As the client (review 265): a 4th value that is not a number (GetItemQualityColor's hex string) is an error.
function Object:SetVertexColor(r, g, b, a)
    if a ~= nil and type(a) ~= "number" then error("bad argument #4 to 'SetVertexColor' (Usage: self:SetVertexColor(color [, a]))", 2) end
    self._vc = { r, g, b, a == nil and 1 or a }
end
function Object:SetDesaturated(on) self._desat = on and true or false end
function Object:IsDesaturated() return self._desat == true end
function Object:SetTexCoord(...) self._tc = { ... } end
function Object:SetRotation(radians) self._rotation = radians end
-- Models: what a model frame was told to draw (an NPC from the cache, a display ID).
function Object:SetCreature(id) self._creature, self._display = id, nil end
function Object:SetDisplayInfo(id) self._display, self._creature = id, nil end
function Object:SetReverseFill(value) self._reverse = value and true or false end
function Object:GetReverseFill() return self._reverse == true end
function Object:GetTexCoord()
    local c = self._tc
    if not c then return 0, 0, 0, 1, 1, 0, 1, 1 end
    if #c == 4 then return c[1], c[3], c[1], c[4], c[2], c[3], c[2], c[4] end
    return unpack(c)
end
function UnitExists() return false end
function UnitIsDeadOrGhost() return false end
function UnitIsVisible() return false end
function Object:GetFrameLevel() return self._level or 1 end
function Object:SetFrameLevel(l) self._level = l end
-- The strata a frame was given (nil until one is set, as the mock always answered before); a new one goes down to the
-- frames it holds (PV7, as the client).
function Object:SetFrameStrata(strata) NewStrata(self, strata) end
function Object:GetFrameStrata() return self._strata end
-- (As the client: a file or atlas goes onto the bar's own texture region - a new object only for a texture passed.)
function Object:SetStatusBarTexture(t) self._sbt = type(t) == "table" and t or self._sbt or New("Texture", self) end
function Object:GetStatusBarTexture() return self._sbt end
function Object:AddMaskTexture(mask)
    self._masks = self._masks or {}
    self._masks[#self._masks + 1] = mask
end
function Object:RemoveMaskTexture(mask)
    for index, texture in ipairs(self._masks or {}) do
        if texture == mask then
            table.remove(self._masks, index)
            return
        end
    end
end
function Object:GetMaskTexture(index) return self._masks and self._masks[index] end
local METADATA = { Title = "KumiUI", ["X-Slash"] = "ku" }
C_AddOns = { GetAddOnMetadata = function(_, field) return METADATA[field] or "0.6.58" end }
MOCK_ADDON_DEPENDENCIES = {}
function C_AddOns.GetAddOnDependencies(name)
    return unpack(MOCK_ADDON_DEPENDENCIES[name] or {})
end
function Object:GetCenter() return 960, 540 end
function Object:StartMoving() end
function Object:StopMovingOrSizing() end
MET_DB_MOCK = {}
KumiUI.db = MET_DB_MOCK; KumiUI.state = MET_DB_MOCK
Settings = { RegisterCanvasLayoutCategory = function(frame, name) MOCK_CANVAS = frame; return { GetID = function() return 1 end } end,
    RegisterAddOnCategory = function() end, RegisterCanvasLayoutSubcategory = function() return { GetID = function() return 2 end } end }
SettingsPanel = CreateFrame("Frame", "SettingsPanel")
function HideUIPanel(f) f:Hide() end
function Object:HasFocus() return self._focus == true end
function Object:SetNumeric() end
function CreateObjectPool(create, reset)
    local pool = { active = {}, free = {} }
    function pool:Acquire()
        local o = table.remove(self.free)
        local new = false
        if not o then o = create(); new = true end
        self.active[o] = true
        return o, new
    end
    function pool:ReleaseAll()
        for o in pairs(self.active) do reset(self, o); table.insert(self.free, o) end
        self.active = {}
    end
    function pool:EnumerateActive() return pairs(self.active) end
    return pool
end
C_Item = { GetItemIconByID = function(id) return 1000 + id end, GetItemQualityByID = function() return 3 end,
    -- As the client: r, g, b and the color's hex string.
    GetItemQualityColor = function(quality)
        local colors = { [0] = { 0.62, 0.62, 0.62 }, { 1, 1, 1 }, { 0.12, 1, 0 }, { 0, 0.44, 0.87 }, { 0.64, 0.21, 0.93 },
            { 1, 0.5, 0 } }
        local c = colors[quality] or colors[1]
        return c[1], c[2], c[3], "ffffffff"
    end }
C_Spell = { GetSpellTexture = function(id) return 2000 + id end }
function UnitClass() return "Warrior", "WARRIOR" end
function SetPortraitTexture() end
function Object:SetColorTexture(r, g, b, a) self._solid, self._tex, self._atlas = { r, g, b, a or 1 }, nil, nil; return true end
function Object:SetTexture(t) self._tex, self._solid = t, nil; return true end
function Object:SetAtlas(atlas) self._atlas, self._tex, self._solid = atlas, "atlas:" .. tostring(atlas), nil; return true end
function Object:GetAtlas() return self._atlas end
function Object:GetTexture() return self._tex end
function Object:SetThumbTexture(t) self._thumb = type(t) == "table" and t or New("Texture", self) end
function Object:GetThumbTexture() return self._thumb end
function Object:GetNumPoints() return #self._points end
-- As the client gives it: point, relative frame (the parent when none was given), relative point, x, y - whatever
-- short form it was set with (SetPoint("TOPLEFT", 4, -2), SetPoint("LEFT", frame, 0, 1)).
function Object:GetPoint(i)
    local p = self._points[i or 1]
    if not p then return end
    local point, rel, relPoint, x, y = p[1], p[2], p[3], p[4], p[5]
    if type(rel) == "number" then
        rel, relPoint, x, y = nil, point, rel, relPoint
    elseif type(relPoint) == "number" then
        relPoint, x, y = point, relPoint, x
    end
    if rel == nil then rel = self._parent end
    return point, rel, relPoint or point, x or 0, y or 0
end
function Object:GetLeft() return 0 end
function Object:GetRight() return self._w end
function Object:GetTop() return self._h end
function Object:GetBottom() return 0 end
function Object:GetRect() return 0, 0, self._w, self._h end
function Object:GetFontString() return self._fs end
function Object:SetFontString(f) self._fs = f end
-- Review 271: a font set is the font read back (font objects and strings), as in the game.
-- The client takes only its own flags (2026-10-11: "thin" passed to SetFont broke in game, not here).
local FONT_FLAGS = { OUTLINE = true, THICKOUTLINE = true, MONOCHROME = true, FILTER = true, FIXEDHEIGHT = true,
    NEVERCULL = true, SLUG = true, THICK = true }
-- MOCK_FONT_FAIL[file] = n: that font file fails to load n more times (one the game has not read yet), true: always.
MOCK_FONT_FAIL = {}
function Object:SetFont(file, size, flags)
    for flag in tostring(flags or ""):gmatch("[^,%s]+") do
        if not FONT_FLAGS[flag] then error("bad argument #3 to 'SetFont' (unsupported flag " .. flag .. ")", 2) end
    end
    local fail = MOCK_FONT_FAIL[file]
    if fail then
        if fail ~= true then MOCK_FONT_FAIL[file] = fail > 1 and fail - 1 or nil end
        return false
    end
    self._font = { file, size, flags or "" }
    return true
end
-- A font object set with SetFontObject answers for the text, as in the client.
function Object:GetFont()
    local f = self._font
    if type(f) == "table" and getmetatable(f) ~= nil and f.GetFont then return f:GetFont() end
    if f then return f[1], f[2], f[3] end
    return "Fonts\ARIALN.TTF", 12, ""
end
function Object:SetTextHeight(size)
    local file, _, flags = self:GetFont()
    self:SetFont(file, size, flags)
end
function Object:SetJustifyH(value) self._justifyH = value end
function Object:GetJustifyH() return self._justifyH or "CENTER" end
function Object:GetChildren() return unpack(self._children or {}) end
function Object:GetRegions() return unpack(self._regions or {}) end
function Object:GetName() return self._name end
function Object:GetID() return self._id or 0 end
function Object:GetNormalTexture() self._nt = self._nt or New("Texture", self); return self._nt end
function Object:GetHighlightTexture() self._ht = self._ht or New("Texture", self); return self._ht end
function Object:GetPushedTexture() self._pt = self._pt or New("Texture", self); return self._pt end
function Object:SetStatusBarColor(red, green, blue, alpha)
    self._barColor = { red, green, blue, alpha or 1 }
end
function Object:GetStatusBarColor()
    if self._barColor then return unpack(self._barColor) end
    return 1, 1, 1, 1
end
function Object:GetAlpha() return 1 end
function Object:GetVerticalScroll() return self._vscroll or 0 end
function Object:SetScrollChild(child) self._scrollChild = child end
function Object:GetScrollChild() return self._scrollChild end
function Object:SetVerticalScroll(value) self._vscroll = value end
function Object:GetVerticalScrollRange() return 0 end
function Object:SetHorizontalScroll(value) self._hscroll = value end
function Object:GetHorizontalScroll() return self._hscroll or 0 end
function Object:UpdateScrollChildRect() end
function Object:GetMinMaxValues() return self._min or 0, self._max or 1 end
function Object:GetNumLetters() return #self._text end
function Object:GetDrawLayer() return self._layer or "ARTWORK", self._sublevel or 0 end
function Object:SetDrawLayer(layer, sublevel) self._layer, self._sublevel = layer, sublevel end
function Object:SetBlendMode(mode) self._blend = mode end
function Object:GetBlendMode() return self._blend or "BLEND" end
-- Review 271: the color set is the color read back (the themes' repaint compares them), as in the game.
function Object:SetTextColor(r, g, b, a) self._tc = { r, g, b, a or 1 } end
function Object:GetTextColor() local c = self._tc; if c then return c[1], c[2], c[3], c[4] end; return 1, 1, 1, 1 end
function Object:GetVertexColor() local c = self._vc; if c then return c[1], c[2], c[3], c[4] end; return 1, 1, 1, 1 end
function Object:IsMouseClickEnabled() return self._mouseClick ~= false end
function Object:IsMouseMotionEnabled() return self._mouseMotion ~= false end
function Object:IsMouseWheelEnabled() return self._mouseWheel == true end
function Object:SetMouseClickEnabled(on) self._mouseClick = on == true end
function Object:SetMouseMotionEnabled(on) self._mouseMotion = on == true end
function Object:EnableMouseWheel(on) self._mouseWheel = on == true end
function Object:IsMouseEnabled() return self:IsMouseClickEnabled() or self:IsMouseMotionEnabled() end
function Object:EnableMouse(on)
    self:SetMouseClickEnabled(on)
    self:SetMouseMotionEnabled(on)
end
function Object:SetHitRectInsets(l, r, t, b) self._hitInsets = { l or 0, r or 0, t or 0, b or 0 } end
function Object:GetHitRectInsets() local i = self._hitInsets or { 0, 0, 0, 0 }; return i[1], i[2], i[3], i[4] end
function GetRealmName() return "Silvermoon" end
function UnitName() return "Tester" end
function UnitGUID() return "Player-1" end
function UnitFullName(unit)
    local name, realm = UnitName(unit)
    return name, realm or GetRealmName()
end
function UnitLevel() return 80 end
function UnitFactionGroup() return "Horde" end
function UnitRace() return "Orc", "Orc" end
function GetCurrentRegion() return 3 end
function GetTime() return MOCK_FRAME_TIME or 0 end
function GetFramerate() return 60 end
function GetNetStats() return 0, 0, 18, 42 end
-- A post-hook like the game's: the original runs, then the hook with the same arguments (review 285: Edit layout holds
-- a veiled frame's alpha through one). Nothing to hook: nothing happens.
function hooksecurefunc(target, name, hook)
    if type(target) == "string" then target, name, hook = _G, target, name end
    if type(target) ~= "table" or type(name) ~= "string" or type(hook) ~= "function" then return end
    local original = target[name]
    if type(original) ~= "function" then return end
    target[name] = function(...)
        local a, b, c, d = original(...)
        hook(...)
        return a, b, c, d
    end
end
function IsLoggedIn() return false end
function geterrorhandler() return function(e) print("LUA ERROR:", e) end end
function securecallfunction(f, ...) return f(...) end
function GetSpecializationInfoByID(id) return id, "Spec" .. id, "", 3000 + id end
-- Personal Info retains the native rune reader from initialization.
MOCK_RUNE_COOLDOWN = false
function GetRuneCooldown(index)
    if MOCK_RUNE_COOLDOWN then return MOCK_RUNE_COOLDOWN(index) end
end
C_Spell.GetSpellName = function(id) return "Spell" .. id end
function GetCursorPosition() return 100, 100 end
function IsMouselooking() return MOCK_MOUSELOOK == true end -- review 248: the cursor trail pauses while it is true
function Object:SetClipsChildren(on) self._clips = on and true or false end
function Object:DoesClipChildren() return self._clips == true end
-- (A frame drawn flat - its regions ordered by draw layer alone: the nameplates' own plates, EU5.)
function Object:SetFlattensRenderLayers(on) self._flat = on and true or false end
function Object:GetFlattensRenderLayers() return self._flat == true end
function Object:SetCooldown() end
-- A message frame's lines (2026-10-22: the chat's search window lists its finds in one).
function Object:Clear() if self._messages then self._messages = {} end end
function Object:AddMessage(text, r, g, b, ...)
    self._messages = self._messages or {}
    self._messages[#self._messages + 1] = { text = text, r = r, g = g, b = b, extra = { ... } }
end
function Object:GetNumMessages() return self._messages and #self._messages or 0 end
function IsAltKeyDown() return false end
function IsShiftKeyDown() return false end
function Object:SetPropagateKeyboardInput(on) self._propagate = on and true or false end
function Object:GetPropagateKeyboardInput() return self._propagate == true end
function Object:EnableKeyboard() end
function Object:RegisterForClicks() end
MET_DB_MOCK.timerEnabled = true
MET_DB_MOCK.uiMode = true
MET_DB_MOCK.modules = { readyCheck = true, markers = true, cursor = true, breakdown = true, uiChat = true,
    uiFrames = true, uiCast = true, uiMeter = true, uiParty = true, uiPersonal = true, uiBars = true }
MET_DB_MOCK.uiModules = {
    chat = { fade = 10, fontSize = 13, maxLines = 8, bgOpacity = 0, timestamps = false },
    meter = { mode = "damage", segment = "current", thickness = 2, width = 240, hoverOpacity = 55, headerMode = "hover",
        rowHeight = 22 },
    frames = { player = true, target = true, focus = true, width = 150, healthHeight = 34, powerHeight = 6 },
    cast = { width = 260, height = 14 }, party = { style = "minimal", layout = "vertical", width = 160, barHeight = 4,
        debuffIcons = 3, sort = "role" },
    raid = { raidStyle = "healer", raidWidth = 80, raidHeight = 38, raidAuraSize = 12,
        raidBuffSize = 12, raidMinimalAuraSize = 12, raidDebuffIcons = 2 },
    personal = { width = 200, hpHeight = 5, resourceHeight = 3, outOfCombat = 30 },
    bars = { preset = "2b2r", selected = 1, outOfCombat = 40, keybinds = true, macroNames = false },
}
MET_DB_MOCK.colors = {}
function wipe(t) for k in pairs(t) do t[k] = nil end return t end
-- strsplit(delimiters, text) as the game has it: every piece, empty ones too.
function strsplit(delimiter, text)
    local pieces, start = {}, 1
    while true do
        local first, last = string.find(text, delimiter, start, true)
        if not first then pieces[#pieces + 1] = text:sub(start) break end
        pieces[#pieces + 1] = text:sub(start, first - 1)
        start = last + 1
    end
    return unpack(pieces)
end
function InCombatLockdown() return false end
-- Shared with the full Core fixture: the UI harness also mounts and retires secure unit-frame services.
function RegisterUnitWatch(f)
    f._watched = true
    local unit = f.unit or f:GetAttribute("unit")
    -- Native unit watch immediately evaluates the unit, including re-showing a previously hidden slot.
    if unit then
        local show = UnitExists(unit) and true or false
        if f:IsShown() ~= show then f:SetShown(show) end
    end
end
function UnregisterUnitWatch(f) f._watched = nil end
RegisterStateDriver = RegisterStateDriver or function() end
UnregisterStateDriver = UnregisterStateDriver or function() end
GetMoney = GetMoney or function() return 0 end
GetRealZoneText = GetRealZoneText or function() return "Dornogal" end
GetGameTime = GetGameTime or function() return 12, 0 end
function IsInGroup() return false end
function IsInRaid() return false end
function Object:SetFormattedText(fmt, ...) self:SetText(string.format(fmt, ...)) end
function Object:SetAlpha(a) self._alpha = a end
function Object:GetAlpha() return self._alpha or 1 end

function Object:SetAttribute(name, value)
    self._attrs = self._attrs or {}
    self._attrs[name] = value
    self:_Fire("OnAttributeChanged", name, value)
end
function Object:GetAttribute(name) return self._attrs and self._attrs[name] end

function Object:CreateAnimationGroup()
    if self._kind == "AnimationGroup" then return nil end
    local group = New("AnimationGroup", self)
    -- Animations are kept (group._anims) with what shapes them, for tests of an effect's motion; a region's groups too
    -- (self._groups).
    group._anims = {}
    self._groups = self._groups or {}
    table.insert(self._groups, group)
    function group:CreateAnimation(kind)
        local anim = New(kind or "Animation", self)
        anim._order, anim._duration, anim._delay = 1, 0, 0
        function anim:SetOrder(order) self._order = order end
        function anim:SetDuration(seconds) self._duration = seconds end
        function anim:GetDuration() return self._duration end
        function anim:SetEndDelay(seconds) self._endDelay = seconds end
        function anim:SetStartDelay(seconds) self._delay = seconds end
        function anim:SetSmoothing(smoothing) self._smoothing = smoothing end
        function anim:SetOffset(x, y) self._offset = { x, y } end
        function anim:GetOffset() local o = self._offset or { 0, 0 }; return o[1], o[2] end
        function anim:SetScaleFrom(x, y) self._scaleFrom = { x, y } end
        function anim:SetScaleTo(x, y) self._scaleTo = { x, y } end
        function anim:GetScaleFrom() local s = self._scaleFrom or { 1, 1 }; return s[1], s[2] end
        function anim:GetScaleTo() local s = self._scaleTo or { 1, 1 }; return s[1], s[2] end
        function anim:SetDegrees(degrees) self._degrees = degrees end
        function anim:SetTarget(region) self._target = region end
        function anim:GetTarget() return self._target or self:GetParent():GetParent() end
        function anim:GetDegrees() return self._degrees or 0 end
        function anim:SetOrigin(point, x, y) self._origin = { point, x, y } end
        function anim:SetFromAlpha(alpha) self._fromAlpha = alpha end
        function anim:GetFromAlpha() return self._fromAlpha or 0 end
        function anim:SetToAlpha(alpha) self._toAlpha = alpha end
        function anim:GetToAlpha() return self._toAlpha or 0 end
        table.insert(self._anims, anim)
        return anim
    end
    function group:Play() self._playing, self._paused = true, false; self:_Fire("OnPlay") end
    function group:Stop() self._playing, self._paused = false, false end
    -- Paused: still "playing" (as the client reports it), held on its frame.
    function group:Pause() if self._playing then self._paused = true end end
    function group:IsPaused() return self._paused == true end
    function group:IsPlaying() return self._playing end
    function group:SetLooping(looping) self._looping = looping end
    function group:SetToFinalAlpha(final) self._toFinalAlpha = final end
    function group:GetLooping() return self._looping or "NONE" end
    function group:GetAnimations() return unpack(self._anims) end
    return group
end
date = date or os.date
-- Unit API used by the InterfaceMode frames preview (Frames.PreviewView -> sample data).
UnitIsPlayer = UnitIsPlayer or function(unit) return unit == "player" end
UnitCanAttack = UnitCanAttack or function() return false end
UnitCanAssist = UnitCanAssist or function() return true end
function UnitHealth() return 1 end
function UnitHealthMax() return 100 end
function UnitPower() return 50 end
UnitPowerType = UnitPowerType or function() return 0 end
UnitPowerMax = UnitPowerMax or function() return 100 end
-- Console variables (review 70: graphics presets, Boost FPS, CVar browser): a store with defaults and help.
Enum.ConsoleCommandType = { Cvar = 0, Command = 1 }
MOCK_CVAR_LIST = {
    { "graphicsTextureResolution", "2" }, { "graphicsSpellDensity", "2" }, { "graphicsProjectedTextures", "1" },
    { "graphicsViewDistance", "7" }, { "graphicsEnvironmentDetail", "7" }, { "graphicsGroundClutter", "7" },
    { "graphicsShadowQuality", "4" }, { "graphicsLiquidDetail", "2" }, { "sunShafts", "2" },
    { "graphicsParticleDensity", "5" }, { "graphicsSSAO", "3" }, { "graphicsDepthEffects", "2" },
    { "graphicsComputeEffects", "3" }, { "graphicsOutlineMode", "2" }, { "weatherDensity", "2" },
    { "ffxGlow", "1" }, { "ffxDeath", "1" }, { "raidGraphicsShadowQuality", "4" },
    { "raidGraphicsViewDistance", "7" },
    { "nameplateMaxDistance", "41", "Maximum distance to show a nameplate", true },
    { "cameraDistanceMaxZoomFactor", "1.9", "Maximum camera zoom factor" },
    { "Sound_EnableAll", "1", "Enable all sound" },
    { "SpellQueueWindow", "400", "Spell queue window in milliseconds" },
}
MOCK_CVARS, MOCK_CVAR_DEFAULTS, MOCK_CVAR_SECURE = {}, {}, {}
for _, entry in ipairs(MOCK_CVAR_LIST) do
    MOCK_CVARS[entry[1]], MOCK_CVAR_DEFAULTS[entry[1]], MOCK_CVAR_SECURE[entry[1]] = entry[2], entry[2], entry[4]
end
C_CVar = {
    GetCVar = function(name) return MOCK_CVARS[name] end,
    SetCVar = function(name, value)
        if MOCK_CVARS[name] == nil then return false end
        MOCK_CVARS[name] = tostring(value)
        return true
    end,
    GetCVarDefault = function(name) return MOCK_CVAR_DEFAULTS[name] end,
    GetCVarInfo = function(name)
        if MOCK_CVARS[name] == nil then return nil end
        return MOCK_CVARS[name], MOCK_CVAR_DEFAULTS[name], false, false, false, MOCK_CVAR_SECURE[name] == true, false
    end,
}
C_Console = { GetAllCommands = function()
    local list = { { command = "reloadui", help = "Reload the interface", commandType = 1 } }
    for _, entry in ipairs(MOCK_CVAR_LIST) do
        list[#list + 1] = { command = entry[1], help = entry[3] or "", commandType = 0 }
    end
    return list
end }

-- Geometry (opt-in: MOCK_GEOMETRY = true; 2026-10-13, the previews' container and centering): a region's rect from its
-- anchors as the client lays it out - each point on its anchor's rect (the parent's by default) plus its offsets in the
-- region's own scale; a side from two opposite points, else from one point and the region's own size (a font string's:
-- its text); SetAllPoints the parent's (or the given frame's) rect. The effective scale is the parents' scales
-- multiplied, the getters answer in the region's own units (screen units / effective scale), as the client's do. Off,
-- every getter answers as the mock always has.
local plainGetters = { GetLeft = Object.GetLeft, GetRight = Object.GetRight, GetTop = Object.GetTop,
    GetBottom = Object.GetBottom, GetRect = Object.GetRect, GetCenter = Object.GetCenter, GetWidth = Object.GetWidth,
    GetHeight = Object.GetHeight, GetSize = Object.GetSize, GetEffectiveScale = Object.GetEffectiveScale,
    IsVisible = Object.IsVisible }
local SIDES = { TOPLEFT = { "L", "T" }, TOP = { "C", "T" }, TOPRIGHT = { "R", "T" }, LEFT = { "L", "M" },
    CENTER = { "C", "M" }, RIGHT = { "R", "M" }, BOTTOMLEFT = { "L", "B" }, BOTTOM = { "C", "B" },
    BOTTOMRIGHT = { "R", "B" } }
local function Effective(o, depth)
    local scale = rawget(o, "_scale") or 1
    if rawget(o, "_ignoreParentScale") then return scale end
    local parent = rawget(o, "_parent")
    if type(parent) == "table" and parent ~= o and depth < 40 then return scale * Effective(parent, depth + 1) end
    return scale
end
local function OwnSize(o)
    local w, h = rawget(o, "_w") or 0, rawget(o, "_h") or 0
    if rawget(o, "_kind") == "FontString" then
        local text = rawget(o, "_text") or ""
        if w <= 0 then w = #(text:gsub("[\128-\191]", "")) * 7 end
        if h <= 0 then h = text ~= "" and 14 or 0 end
    end
    return w, h
end
local function At(rect, point)
    local side = SIDES[point] or SIDES.CENTER
    local x = side[1] == "L" and rect[1] or side[1] == "R" and rect[2] or (rect[1] + rect[2]) / 2
    local y = side[2] == "T" and rect[3] or side[2] == "B" and rect[4] or (rect[3] + rect[4]) / 2
    return x, y
end
-- The rect in screen units: { left, right, top, bottom }, or nil (no anchors, or an anchor without a rect).
local function ScreenRect(o, depth, origin)
    depth = depth or 0
    if depth > 40 then return nil end
    if o == UIParent then return { 0, 1920, 1080, 0 } end
    if o == origin then
        local w, h = OwnSize(o)
        local scale = Effective(o, 0)
        return { 0, w * scale, h * scale, 0 }
    end
    local list = rawget(o, "_points") or {}
    local all = rawget(o, "_allPoints")
    if #list == 0 and all then
        local rel = all == true and rawget(o, "_parent") or all
        list = { { "TOPLEFT", rel, "TOPLEFT" }, { "BOTTOMRIGHT", rel, "BOTTOMRIGHT" } }
    end
    if #list == 0 then return nil end
    local scale = Effective(o, 0)
    local l, r, cx, t, b, cy
    for _, p in ipairs(list) do
        local point, rel, relPoint, x, y = p[1], p[2], p[3], p[4], p[5]
        -- SetPoint(point, x, y) / SetPoint(point, rel, x, y): the offsets moved up, the same point on the anchor.
        if type(rel) == "number" then rel, relPoint, x, y = nil, nil, rel, relPoint end
        if type(relPoint) == "number" then relPoint, x, y = nil, relPoint, x end
        if type(rel) == "string" then rel = _G[rel] end
        if rel == nil then rel = rawget(o, "_parent") end
        local anchor = type(rel) == "table" and ScreenRect(rel, depth + 1, origin)
        if not anchor then return nil end
        -- MOCK_ZERO_RECTS: as the client, a frame with a zero side gives the regions anchored to it no rect.
        if MOCK_ZERO_RECTS and rawget(rel, "_kind") ~= "FontString" and rawget(rel, "_kind") ~= "Texture"
            and (anchor[2] - anchor[1] <= 0 or anchor[3] - anchor[4] <= 0) then return nil end
        local ax, ay = At(anchor, relPoint or point)
        ax, ay = ax + (x or 0) * scale, ay + (y or 0) * scale
        local side = SIDES[point] or SIDES.CENTER
        if side[1] == "L" then l = ax elseif side[1] == "R" then r = ax else cx = ax end
        if side[2] == "T" then t = ay elseif side[2] == "B" then b = ay else cy = ay end
    end
    local w, h = OwnSize(o)
    w, h = w * scale, h * scale
    if l and not r then r = l + w elseif r and not l then l = r - w elseif not l then l, r = cx - w / 2, cx + w / 2 end
    if t and not b then b = t - h elseif b and not t then t = b + h elseif not t then t, b = cy + h / 2, cy - h / 2 end
    return { l, r, t, b }
end
MOCK_SCREEN_RECT = ScreenRect
-- Child layout can be measured inside a scroll child even when the mock has no screen origin for it.
function MOCK_RECT_IN(frame, origin) return ScreenRect(frame, 0, origin) end
local function Own(o, value) return value / Effective(o, 0) end
local function Geometry(name, fn)
    Object[name] = function(self, ...)
        if not MOCK_GEOMETRY then return plainGetters[name](self, ...) end
        return fn(self, ...)
    end
end
Geometry("GetEffectiveScale", function(self) return Effective(self, 0) end)
Geometry("GetLeft", function(self) local r = ScreenRect(self); if r then return Own(self, r[1]) end end)
Geometry("GetRight", function(self) local r = ScreenRect(self); if r then return Own(self, r[2]) end end)
Geometry("GetTop", function(self) local r = ScreenRect(self); if r then return Own(self, r[3]) end end)
Geometry("GetBottom", function(self) local r = ScreenRect(self); if r then return Own(self, r[4]) end end)
Geometry("GetCenter", function(self)
    local r = ScreenRect(self)
    if r then return Own(self, (r[1] + r[2]) / 2), Own(self, (r[3] + r[4]) / 2) end
end)
Geometry("GetRect", function(self)
    local r = ScreenRect(self)
    if r then return Own(self, r[1]), Own(self, r[4]), Own(self, r[2] - r[1]), Own(self, r[3] - r[4]) end
end)
Geometry("GetWidth", function(self)
    local r = ScreenRect(self)
    if r then return Own(self, r[2] - r[1]) end
    return (OwnSize(self))
end)
Geometry("GetHeight", function(self)
    local r = ScreenRect(self)
    if r then return Own(self, r[3] - r[4]) end
    local _, h = OwnSize(self)
    return h
end)
Geometry("GetSize", function(self) return self:GetWidth(), self:GetHeight() end)
-- Visible: shown, and every parent shown (as the client's IsVisible).
Geometry("IsVisible", function(self)
    local frame = self
    for _ = 1, 40 do
        if not frame then return true end
        if rawget(frame, "_shown") == false then return false end
        frame = rawget(frame, "_parent")
    end
    return true
end)
function Object:SetAllPoints(rel) self._allPoints = rel or true end
local clearPoints = Object.ClearAllPoints
function Object:ClearAllPoints()
    clearPoints(self)
    self._allPoints = nil
end
