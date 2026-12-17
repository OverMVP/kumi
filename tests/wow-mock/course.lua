local pump, chapter = ...
local function find(parent, text, hp)
    if not parent:IsShown() then return end
    if text then
        for _, region in ipairs({parent:GetRegions()}) do
            if region:IsShown() and region._text and region._text:sub(1, #text) == text then return parent end
        end
    elseif parent._kind == "StatusBar" and parent:GetValue() == hp then
        return parent
    end
    for _, child in ipairs({parent:GetChildren()}) do
        local match = find(child, text, hp)
        if match then return match end
    end
end

SlashCmdList.KUMI_KUMICHECK("")
pump(30)
local checkbox = assert(find(UIParent, "Group ready"))
local dot
for _, region in ipairs({checkbox:GetRegions()}) do
    if type(region._tex) == "string" and region._tex:match("Dot%.tga$") then dot = region end
end
assert(dot and not dot:IsShown())
checkbox:Click()
pump(10)
assert(dot:IsShown(), "A click must update the image")
if chapter == 9 then assert(find(UIParent, "Session "), "Missing Playtime badge") end
SlashCmdList.KUMI_KUMICHECK("")
pump(20)
if chapter < 3 then return end

local health = { target = 64, party1 = 36 }
UnitHealth = function(unit) return health[unit] or 1 end
MOCK_UNITS.target = {}
local base = CreateFrame("Frame", nil, UIParent)
base.GetUnit = function() return "nameplate1" end
base.UnitFrame = CreateFrame("Frame", nil, base)
base.UnitFrame.unit = "nameplate1"
base.UnitFrame.HealthBarsContainer = {}
C_NamePlate = { GetNamePlateForUnit = function(unit)
    if unit == "target" or unit == "nameplate1" then return base end
end }
UnitNameplateShowsWidgetsOnly = function() return false end
UnitIsGameObject = function() return false end
MOCK_Fire("PLAYER_TARGET_CHANGED")
pump(15)
assert(find(UIParent, nil, 64), "Target did not bind")
if chapter >= 4 then
    assert(find(base, nil, 64), "Missing attached reading")
    MOCK_Fire("NAME_PLATE_UNIT_REMOVED", "nameplate1")
    pump(10)
    assert(not find(base, nil, 64) and find(UIParent, nil, 64), "Only the fixed HUD should remain")
end
if chapter < 6 then return end
MOCK_UNITS.party1 = {}
MOCK_Fire("GROUP_ROSTER_UPDATE")
pump(15)
assert(find(UIParent, nil, 36), "Late party join")
if chapter < 7 then return end

local reads, raid, occupant = 0, true, "Member-A"
IsInRaid = function() return raid end
GetNumGroupMembers = function() reads = reads + 1; return 40 end
UnitGUID = function(unit) return unit == "raid40" and occupant or unit end
for i = 1, 40 do MOCK_UNITS["raid" .. i] = {} end
health.raid40 = 71
for i = 1, 4 do MOCK_Fire("GROUP_ROSTER_UPDATE") end
pump(60)
assert(reads == (chapter >= 8 and 1 or 4), "Count roster reads per burst")
local last = assert(find(UIParent, nil, 71), "Missing last raid slot")
occupant, health.raid40 = "Member-B", 58
MOCK_Fire("GROUP_ROSTER_UPDATE")
pump(15)
assert(last:GetValue() == 58, "Same slot, different occupant")
raid = false
MOCK_Fire("GROUP_ROSTER_UPDATE")
pump(40)
assert(find(UIParent, nil, 36) and not find(UIParent, nil, 58), "Restore party")
print("Course: membership reads per burst, 40 slots, replacement and exit passed")
