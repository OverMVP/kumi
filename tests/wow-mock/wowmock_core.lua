-- WoW's xpcall forwards extra arguments (Lua 5.1's does not).
local rawxpcall = xpcall
function xpcall(f, handler, ...)
    local n, args = select("#", ...), { ... }
    return rawxpcall(function() return f(unpack(args, 1, n)) end, handler)
end
-- Extra globals needed to load the whole addon (not only UIKit).
MOCK_ADDON_TABLE = {}
-- Some modules save the native binding query when the plugin loads.
local bindingReader
function GetBindingKey(command)
    if bindingReader then return bindingReader(command) end
end
function MOCK_SetBindingReader(reader)
    local saved = bindingReader
    bindingReader = reader
    return saved
end
-- The client retains its totem query functions while the active slots change.
local totemInfo, totemDuration
function GetTotemInfo(slot)
    if totemInfo then return totemInfo(slot) end
    return false, "", 0, 0, nil, 1, nil
end
function GetTotemDuration(slot)
    if totemDuration then return totemDuration(slot) end
end
function MOCK_SetTotemReaders(info, duration)
    local previousInfo, previousDuration = totemInfo, totemDuration
    totemInfo, totemDuration = info, duration
    return previousInfo, previousDuration
end
-- Native named fonts report their name when passed to a cooldown's font binding.
local createNamedFont = CreateFont
function CreateFont(name)
    local font = createNamedFont(name)
    font._name = name
    return font
end
function MOCK_Fire(event, ...)
    if event == "PLAYER_LOGIN" then MOCK_LOGGED_IN = true end
    local seen = {}
    for _, f in ipairs(MOCK_EVENT_FRAMES) do
        local units = f._units and f._units[event]
        local unitMatch = true
        if units then
            unitMatch = false
            for _, unit in ipairs(units) do if unit == (...) then unitMatch = true end end
        end
        if not seen[f] and f._events[event] and unitMatch then
            seen[f] = true
            local handler = f:GetScript("OnEvent")
            if handler then handler(f, event, ...) end
        end
    end
    -- The fight's end hands its waiting work to App.Scheduler (the next frames): the tests see those frames pass.
    if event == "PLAYER_REGEN_ENABLED" and KumiUI and KumiUI.Scheduler then KumiUI.Scheduler.Flush() end
end
SlashCmdList = {}
hash_SlashCmdList = {}
function hooksecurefunc(tbl, name, fn)
    if type(tbl) == "string" then tbl, name, fn = _G, tbl, name end
    local original = tbl[name]
    if type(original) ~= "function" then return end
    tbl[name] = function(...) local r = { original(...) }; fn(...); return unpack(r) end
end
function geterrorhandler() return function(e) print("LUA ERROR:", e, debug.traceback()) ; MOCK_ERRORS = (MOCK_ERRORS or 0) + 1 end end
function securecallfunction(f, ...) return f(...) end
function IsLoggedIn() return MOCK_LOGGED_IN == true end
function InCombatLockdown() return false end
MOCK_FRAME_TIME = 0
function GetTime() return MOCK_FRAME_TIME end
function GetTimePreciseSec() return MOCK_FRAME_TIME end
MOCK_PROFILE_CLOCK = false
function debugprofilestop()
    if MOCK_PROFILE_CLOCK then return MOCK_PROFILE_CLOCK() end
    return GetTime() * 1000
end
function AcceptResurrect() end
-- The Talking Head driver captures these native functions when its bundle loads.
MOCK_PLAY_SOUND, MOCK_STOP_SOUND = false, false
function PlaySound(...)
    if MOCK_PLAY_SOUND then return MOCK_PLAY_SOUND(...) end
    return false, nil
end
function StopSound(...)
    if MOCK_STOP_SOUND then return MOCK_STOP_SOUND(...) end
end
function C_CVar.GetCVarBool(name) return C_CVar.GetCVar(name) == "1" end
function GetServerTime() return 0 end
function time() return 0 end
function date() return "" end
function strtrim(s) return (s:gsub("^%s+", ""):gsub("%s+$", "")) end
function UnitName() return "Tester" end
function GetRealmName() return "Silvermoon" end
function UnitFactionGroup() return "Horde" end
function UnitRace() return "Orc", "Orc" end
function GetCurrentRegion() return 3 end
function GetLocale() return MOCK_LOCALE or "enUS" end
function IsInGroup() return false end
function GetNumGroupMembers() return 0 end
function GetNumSubgroupMembers() return 0 end
function IsInInstance() return false, "none" end
function GetMacroIndexByName() return 0 end
function Ambiguate(name) return name end -- AceComm takes it at load (CHAT_MSG_ADDON in the tests)
function GetNumMacros() return 0, 0 end
function UnitAffectingCombat() return false end
function IsAddOnLoaded() return false end
C_AddOns.IsAddOnLoaded = function() return false end
C_ChatInfo = { RegisterAddonMessagePrefix = function() end, InChatMessagingLockdown = function() return false end,
    SendAddonMessage = function() return 0 end, IsAddonMessagePrefixRegistered = function() return false end }
Enum.SendAddonMessageResult = { Success = 0 }
C_ChallengeMode = { IsChallengeModeActive = function() return false end }
C_Map = { GetBestMapForUnit = function() return nil end } -- (the HUD bar's coordinates: none in the mock)
C_Timer.NewTimer = function(_, fn) table.insert(MOCK_TIMERS, fn); return { Cancel = function() end } end
DEFAULT_CHAT_FRAME = CreateFrame("ScrollingMessageFrame", nil, UIParent)
local addChatMessage = DEFAULT_CHAT_FRAME.AddMessage
function DEFAULT_CHAT_FRAME:AddMessage(message, ...)
    addChatMessage(self, message, ...)
    MOCK_CHAT = message
end
Minimap = CreateFrame("Frame", "Minimap")
function Minimap:SetMaskTexture(texture) self._maskTexture = texture end
function Minimap:GetMaskTexture() return self._maskTexture end
function Minimap:SetArchBlobRingScalar(scale) self._archBlobRingScalar = scale end
function Minimap:SetQuestBlobRingScalar(scale) self._questBlobRingScalar = scale end
GameTooltip = CreateFrame("Frame", "GameTooltip")
function GameTooltip:SetOwner(owner, anchor) self.owner, self.anchor = owner, anchor end
function GameTooltip:IsOwned(owner) return self.owner == owner end
function GameTooltip:SetItemByID(itemID) self.itemID = itemID end
print_orig = print
local Object = getmetatable(UIParent)
local rawObject = Object.__index
function MOCK_Method(name, fn)
    -- Object.__index is a function; methods live in its upvalue table reached via rawget on a sample.
end
function GetInstanceInfo() return "Orgrimmar", "none", 0, "", 5, 0, false, 1 end
function UnitIsGroupLeader() return false end
function UnitGroupRolesAssigned() return "DAMAGER" end
function GetSpecialization() return 1 end
function GetSpecializationInfo() return 71, "Arms", "", 132355, "DAMAGER" end
-- The client's specialization API (the bare globals above are its deprecation fallbacks in 12.x): it asks them, so a
-- test that stubs a global steers both; one set to nil answers nil.
C_SpecializationInfo = {}
for _, name in ipairs({ "GetSpecialization", "GetSpecializationInfo", "GetNumSpecializationsForClassID",
    "GetInspectSpecialization" }) do
    C_SpecializationInfo[name] = function(...)
        local fn = rawget(_G, name)
        if fn then return fn(...) end
    end
end
function UnitIsDead() return false end
MOCK_KNOWN_PLAYER_SPELLS = {}
function IsPlayerSpell(id) return MOCK_KNOWN_PLAYER_SPELLS[id] == true end
AuraUtil = { AuraFilters = { RaidPlayerDispellable = "RAID_PLAYER_DISPELLABLE" } }
Enum.GameRule = { TargetFrameBuffsDisabled = 77 }
C_GameRules = { IsGameRuleActive = function() return false end }
function GetRaidTargetIndex() return nil end
function GetMacroInfo() return nil end
function CreateMacro() return 1 end
function EditMacro() end
function GetInventoryItemDurability() return 100, 100 end
function GetInventoryItemLink() return nil end
function UnitLevel() return 80 end
C_SpellBook = { IsSpellKnown = function() return false end }
C_UnitAuras = { GetPlayerAuraBySpellID = function() return nil end, GetAuraDataBySpellName = function() return nil end }
C_Secrets = { ShouldSpellAuraBeSecret = function() return false end, ShouldAurasBeSecret = function() return false end }
C_PartyInfo = {}
C_MythicPlus = {}
C_Container = { GetContainerNumSlots = function() return 0 end,
    GetContainerNumFreeSlots = function() return 0, 0 end }
C_Item.GetItemCount = function() return 0 end
C_ChallengeMode.GetActiveKeystoneInfo = function() return 0 end
C_ChallengeMode.GetActiveChallengeMapID = function() return nil end
C_ChallengeMode.GetDeathCount = function() return 0, 0 end
function GetWorldElapsedTimers() return end
function GetMacroIndexByName() return 0 end
function UnitIsUnit(a, b) return a == b end
function GetSpecializationInfoByID(id) return id, "Spec" .. id, "", 3000 + id end
-- A secure state driver (visibility only, "[group] show; hide" understood): MOCK_StateDrivers() evaluates them again,
-- as the client does on its own.
local stateDrivers = setmetatable({}, { __mode = "k" })
local function EvaluateDriver(f, value)
    if value:find("[group]", 1, true) then f:SetShown(IsInGroup() and true or false) end
end
function RegisterStateDriver(f, state, value)
    if state == "combatlock" then f._combatDriver = value end
    if state ~= "visibility" then return end
    stateDrivers[f] = value
    f._driver = value
    EvaluateDriver(f, value)
end
function UnregisterStateDriver(f, state)
    if state == "visibility" then stateDrivers[f] = nil; f._driver = nil end
end
function MOCK_StateDrivers()
    for f, value in pairs(stateDrivers) do EvaluateDriver(f, value) end
end
function UnitPowerType() return 0 end
function UnitIsPlayer() return false end
function UnitCanAttack() return true end
function UnitCanAssist() return false end
CurveConstants = { ScaleTo100 = {} }
function UnitHealthPercent() return 54 end
function CreateColor(r, g, b, a) return { r = r, g = g, b = b, a = a or 1 } end
MOCK_CLASS_COLORS = {}
C_ClassColor = { GetClassColor = function(className) return MOCK_CLASS_COLORS[className] end }
function UnitClassification() return "normal" end
function UnitCastingInfo() return nil end
function UnitChannelInfo() return nil end
PowerBarColor = { [0] = { r = 0, g = 0, b = 1 } }
-- Nameplate units (review 72): MOCK_UNITS[token] = { player, reaction, class, tapped, role, cast = { name, notInt } }
-- answers the unit API for that token; MOCK_SAME["a:b"] = true makes UnitIsUnit(a, b) true (target, arena1...).
-- Defined before the plugins load: they keep these functions in upvalues.
MOCK_UNITS, MOCK_SAME = {}, {}
MOCK_IMPORTANT_SPELLS = {}
function C_Spell.IsSpellImportant(spell) return MOCK_IMPORTANT_SPELLS[spell] == true end
function UnitSpellTargetName(unit)
    local entry = MOCK_UNITS[unit]
    return entry and entry.castTargetName
end
local baseExists, baseIsPlayer, baseRole, baseCasting = UnitExists, UnitIsPlayer, UnitGroupRolesAssigned, UnitCastingInfo
function UnitExists(unit) if MOCK_UNITS[unit] then return true end return baseExists(unit) end
function UnitIsPlayer(unit) local m = MOCK_UNITS[unit]; if m then return m.player == true end return baseIsPlayer(unit) end
function UnitReaction(unit) local m = MOCK_UNITS[unit]; return m and m.reaction or 5 end
function UnitClassBase(unit) local m = MOCK_UNITS[unit]; return m and m.class or "WARRIOR" end
function UnitIsTapDenied(unit) local m = MOCK_UNITS[unit]; return m and m.tapped or false end
function UnitGroupRolesAssigned(unit)
    local m = MOCK_UNITS[unit]
    if m then return m.role or "NONE" end
    return baseRole(unit)
end
function UnitCastingInfo(unit)
    local m = MOCK_UNITS[unit]
    if m and m.cast then return m.cast.name, "", 136197, 0, 1000, false, "cast1", m.cast.notInt, 686 end
    return baseCasting(unit)
end
function UnitIsUnit(a, b) return a == b or MOCK_SAME[tostring(a) .. ":" .. tostring(b)] == true end
function GetSpecializationRoleByID(id) return MOCK_SPEC_ROLES and MOCK_SPEC_ROLES[id] or "DAMAGER" end
function GetArenaOpponentSpec() end
function UnitThreatSituation(_, unit) local m = MOCK_UNITS[unit]; return m and m.threat or nil end
-- (2026-10-19) A mob's threatPercent = { [unit] = scaled percent }: the player tanks it from status 2.
function UnitDetailedThreatSituation(who, unit)
    local m = MOCK_UNITS[unit]
    local percent = m and m.threatPercent and m.threatPercent[who]
    if percent == nil then return nil end
    return who == "player" and (m.threat or 0) >= 2, m.threat or 0, percent, percent,
        type(percent) == "number" and percent * 10 or percent
end

-- Native Group Frames fixture: show a small real roster and record declarations sent to its AuraContainers.
-- The stock menu is available before the addon docks its native inputs.
function MOCK_StockPlayerMenu()
    local container = CreateFrame("Frame", "MicroMenuContainer", UIParent, "EditModeMicroMenuSystemTemplate")
    local menu = CreateFrame("Frame", "MicroMenu", container)
    for _, name in ipairs({ "CharacterMicroButton", "PlayerSpellsMicroButton", "MainMenuMicroButton" }) do
        CreateFrame("Button", name, menu)
    end
end

function MOCK_GroupAuraFixture()
    local app = KumiUI
    local party = assert(app:Use("uiParty"), "Group Frames did not provide uiParty")
    local oldCreate, oldExists, oldGUID = CreateFrame, UnitExists, UnitGUID
    local oldGroup, oldRaid, oldMembers, oldSubgroup, oldRoster =
        IsInGroup, IsInRaid, GetNumGroupMembers, GetNumSubgroupMembers, GetRaidRosterInfo
    local oldTest, oldEnabled = app.db.testHUD, app:IsModuleSwitchOn("uiParty")
    local native, raid = {}, false
    -- Exercise first registration even when an earlier scenario kept a mounted view for this unit.
    for _, unit in ipairs({ "player", "party1", "raid1", "raid2" }) do
        local button = party.buttons[unit]
        if button then button.viewSignature, button.auraSignature = nil, nil end
    end
    app.db.testHUD = false
    IsInGroup, IsInRaid = function() return true end, function() return raid end
    GetNumGroupMembers, GetNumSubgroupMembers = function() return 2 end, function() return 1 end
    GetRaidRosterInfo = function(index)
        return "Fixture" .. index, 0, 1, 80, "Priest", "PRIEST", "", true, false, "HEALER"
    end
    UnitExists = function(unit) return unit == "player" or unit == "party1" or unit == "raid1" or unit == "raid2" end
    UnitGUID = function(unit) return UnitExists(unit) and "Player-Fixture-" .. unit or nil end
    CreateFrame = function(kind, ...)
        local frame = oldCreate(kind, ...)
        if kind == "AuraContainer" then
            local record = { groups = {}, slots = {}, order = {} }
            native[frame] = record
            local addGroup, addSlot = frame.AddAuraGroup, frame.AddAuraSlot
            frame.AddAuraGroup = function(self, key, filter, options)
                local group = { key = key, filter = filter, options = options }
                record.groups[key] = group
                record.order[#record.order + 1] = group
                if addGroup then return addGroup(self, key, filter, options) end
            end
            frame.AddAuraSlot = function(self, key, filter, options)
                record.slots[key] = { key = key, filter = filter, options = options }
                if addSlot then return addSlot(self, key, filter, options) end
            end
            local line, growth = frame.SetFlowLayoutMaximumLineSize, frame.SetFlowLayoutGrowthDirection
            frame.SetFlowLayoutMaximumLineSize = function(self, size)
                record.lineWidth = size
                if line then return line(self, size) end
            end
            frame.SetFlowLayoutGrowthDirection = function(self, horizontal, vertical)
                record.growth = { horizontal, vertical }
                if growth then return growth(self, horizontal, vertical) end
            end
        end
        return frame
    end
    return {
        apply = function(unit)
            raid = unit:sub(1, 4) == "raid"
            app:SetModuleEnabled("uiParty", true)
            party.Apply()
            app.Scheduler.Flush()
            MOCK_RunTimers()
            return assert(party.buttons[unit], "Group Frames did not mount " .. unit)
        end,
        native = function(row) return row and native[row.frame] end,
        restore = function()
            CreateFrame, UnitExists, UnitGUID = oldCreate, oldExists, oldGUID
            IsInGroup, IsInRaid, GetNumGroupMembers, GetNumSubgroupMembers, GetRaidRosterInfo =
                oldGroup, oldRaid, oldMembers, oldSubgroup, oldRoster
            app.db.testHUD = oldTest
            app:SetModuleEnabled("uiParty", oldEnabled)
            party.Apply()
            app.Scheduler.Flush()
            MOCK_RunTimers()
        end,
    }
end
function MOCK_ProfileControls(page, target, kind, label)
    local anchor = page and page.FindSettingsAnchor and page.FindSettingsAnchor(target)
    if not anchor then return {} end
    local controls = {}
    local function Find(frame)
        if frame:GetObjectType() == kind and (label == nil or frame:GetText() == label) then
            controls[#controls + 1] = frame
        end
        for _, region in ipairs({ frame:GetRegions() }) do
            if region:GetObjectType() == kind and (label == nil or region:GetText() == label) then
                controls[#controls + 1] = region
            end
        end
        for _, child in ipairs({ frame:GetChildren() }) do if child:IsShown() then Find(child) end end
    end
    local parent = anchor.frame
    while parent do
        if not parent:IsShown() then return {} end
        parent = parent:GetParent()
    end
    Find(anchor.frame)
    return controls
end
