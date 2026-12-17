-- Run against the starter assembled from the guides by check-starter.mjs.
local pump, withoutPlaytime, hud = ...
local function find(node, text)
    if not node:IsShown() then return end
    if node._text == text then return node end
    for _, region in ipairs({node:GetRegions()}) do
        if region:IsShown() and region._text == text then return region end
    end
    for _, child in ipairs({node:GetChildren()}) do
        local match = find(child, text)
        if match then return match end
    end
end

local function button(text)
    local label = assert(find(UIParent, text), "Missing visible label: " .. text)
    local frame = label:GetParent()
    assert(frame._kind == "Button", "Expected a button for " .. text)
    return frame
end

local function click(text)
    button(text):Click()
    pump(10)
end

-- The mock records anchors but does not calculate absolute positions.
local function rowOffset(frame)
    local x = 0
    while frame do
        local _, _, _, offset = frame:GetPoint(1)
        x = x + (offset or 0)
        frame = frame:GetParent()
    end
    return x
end

local function dot(frame)
    for _, region in ipairs({frame:GetRegions()}) do
        if type(region._tex) == "string" and region._tex:match("Dot%.tga$") then return region end
    end
    error("Missing dot texture")
end

SlashCmdList.KUMI_KUMICHECK("")
pump(30)
click("Preview greeting")
assert(find(UIParent, "Ahoy, Tester! Press Wave to wave at everyone nearby."), "File route hook uses the imported service on click")
assert(not find(UIParent, "Counter name"), "Settings should start collapsed")
click("Counter settings")
local input = assert(find(UIParent, "Attempts"), "Missing counter name input")
assert(input._kind == "EditBox")
input._text = ""
input:_Fire("OnTextChanged", true)
pump(10)
assert(find(UIParent, "Enter a counter name."), "Blank name must stay a draft")
click("Counter settings")
assert(not find(UIParent, "Counter name"), "The editor should hide")
click("Counter settings")
assert(find(UIParent, "Enter a counter name.") and input:GetText() == "", "Collapsing must preserve the draft")
click("Discard draft")
assert(input:GetText() == "Attempts", "Revert should restore the saved name")
click("Counter settings")

click("Add attempt")
local first = button("Review #1")
click("Review #1")
assert(dot(first):IsShown(), "Expected a checked first attempt")
click("Add attempt")
local second = button("Review #2")
assert(button("Review #1") == first and dot(first):IsShown(), "The mark must follow its row")
assert(not dot(second):IsShown(), "The new row must start unchecked")
assert(rowOffset(second) < rowOffset(first), "New attempts should appear to the left")

click("Counter settings")
local toggle = assert(find(UIParent, "Show total")):GetParent():GetChildren()
assert(toggle and toggle._kind == "Button", "Missing Show total toggle")
toggle:Click()
pump(10)
assert(not find(UIParent, "Review #1") and KumiCheckDB.attemptCounter.showTotal == false, "Hide the list")
toggle:Click()
pump(10)
assert(button("Review #1") == first and dot(first):IsShown(), "Showing the list should preserve checked rows")
click("Counter settings")
click("Add attempt")
click("Add attempt")
assert(not find(UIParent, "Review #1") and button("Review #2") == second, "Remove only the oldest attempt")
assert(not dot(button("Review #4")):IsShown() and not dot(button("Review #3")):IsShown(), "No inherited marks")

click("Settings")
local label = assert(find(UIParent, "Greeting"), "Missing settings grid")
local fields = label:GetParent()
local choice, showPanel, slider = fields:GetChildren()
assert(showPanel._kind == "Button" and slider._kind == "Slider", "Missing settings controls")
local status = assert(find(UIParent, "HUD visible"), "Missing panel status")
local indicator = dot(status:GetParent())
local pulse = indicator._groups[1]
assert(indicator:IsShown() and pulse:IsPlaying(), "Expected an active status indicator")

local function position(frame)
    local _, _, _, x, y = frame:GetPoint(1)
    return x, y
end

local function checkColumns()
    local x = position(choice)
    assert(x > position(label) + 120, "Leave room for the label column")
    assert(x == position(showPanel) and x == position(slider), "Align all controls in column two")
end

checkColumns()
click("Pirate")
showPanel:Click()
pump(10)
slider:_Fire("OnValueChanged", 65, true)
pump(10)
assert(status:GetText() == "HUD hidden" and status._groups[1]:IsPlaying(), "Fade the updated status")
assert(not indicator:IsShown() and not pulse:IsPlaying(), "Stop the hidden indicator")

local window = fields
while window:GetParent() ~= UIParent do window = window:GetParent() end
local width = window:GetWidth()
window:SetWidth(320)
pump(10)
local left = position(label)
local previous = 0
local showLabel = assert(find(fields, "Show panel"))
local percent = assert(find(fields, "Opacity · 65%"))
for _, item in ipairs({label, choice, showLabel, showPanel, percent, slider}) do
    local x, y = position(item)
    assert(x == left and y < previous, "Stack labels and controls in order")
    previous = y
end
local saved = KumiCheckDB.greeting
assert(saved.style == "pirate" and saved.showHud == false and saved.opacity == 65, "Preserve settings on resize")
window:SetWidth(width)
pump(10)
checkColumns()
click("Reset panel")
assert(status:GetText() == "HUD visible" and find(fields, "Opacity · 100%"), "Refresh the form on reset")
assert(indicator._groups[1] == pulse and pulse:IsPlaying(), "Reuse the indicator on reset")
click("Home")
assert(not pulse:IsPlaying(), "Stop the indicator when leaving Settings")
print("Starter settings: grid, resize, editing, reset and motion passed")

click("Find")
local message = assert(find(UIParent, "Find a greeting setting"))
local query = message:GetParent():GetChildren()
assert(query._kind == "EditBox", "Missing Find input")
local function typeQuery(text)
    query._text = text
    query:_Fire("OnTextChanged", true)
end
typeQuery("alpha")
query:_Fire("OnEnterPressed")
pump(15)
assert(find(UIParent, "> Opacity · 100%"), "Enter should flush the pending alias query")
click("Home")
click("Settings")
assert(find(UIParent, "Opacity · 100%"), "Do not retain a stale marker on re-entry")
click("Find")
assert(query:GetText() == "", "Leaving Find must clear the query")
typeQuery("/settings")
pump(10)
assert(find(UIParent, "Opacity"), "A route query should also offer individual controls")
click("All settings")
assert(find(UIParent, "Opacity · 100%") and find(UIParent, "Greeting") and find(UIParent, "Show panel"),
    "A page link should open Settings without marking a field")
click("Find")
assert(query:GetText() == "", "Following a page link must clear the query")
typeQuery("unmatched")
pump(10)
assert(find(UIParent, "No matches"), "Report an empty search")
typeQuery("/settings visibilty")
pump(10)
click("Show panel")
assert(find(UIParent, "> Show panel"), "Navigate to the matching field")
click("Home")
print("Starter search: pending Enter, re-entry, page link, empty results and fuzzy route passed")

click("Plugins")
if withoutPlaytime then
    assert(find(UIParent, "Off · Shows how long you have played this session"), "Playtime should be disabled")
    click("Home")
    assert(not find(UIParent, "Playtime") and not find(UIParent, "Session time"), "Disabled plugin left a tab")
    SlashCmdList.KUMI_KUMICHECK("")
    pump(30)
    print("Starter plugins: clean reload without Playtime passed")
    return
end
local text = assert(find(UIParent, "Running · Shows how long you have played this session"))
local _, enable = text:GetParent():GetParent():GetChildren()
local changed, restored, saves = nil, nil, 0
C_AddOns.DisableAddOn = function(addon) changed = addon end
C_AddOns.EnableAddOn = function(addon) restored = addon end
C_AddOns.SaveAddOns = function() saves = saves + 1 end
enable:Click()
pump(10)
assert(changed == "KumiCheck_playtime" and saves == 1, "Save the selected plugin")
assert(find(UIParent, "Reload UI"), "Offer a reload after disabling a running plugin")
local function playtimeTab()
    -- The incremental build check renames the tab.
    return find(UIParent, "Session time") and "Session time" or "Playtime"
end
click("Home")
click(playtimeTab())
assert(find(UIParent, "This session"), "A running plugin stays available until reload")
click("Plugins")
local running = assert(find(UIParent, "Running · Shows how long you have played this session"))
local _, restore = running:GetParent():GetParent():GetChildren()
restore:Click()
pump(10)
assert(restored == "KumiCheck_playtime" and saves == 2, "Re-enable Playtime")
assert(not find(UIParent, "Reload UI"), "No pending reload after restoring the original selection")
click("Home")
print("Starter plugins: disable, re-entry and undo passed")
SlashCmdList.KUMI_KUMICHECK("")
pump(30)
print("Starter components: draft, disclosure, keyed reorder, visibility and removal passed")

if not hud then return end
local launcher = assert(Minimap:GetChildren(), "Missing minimap launcher")
assert(launcher._kind == "Button" and launcher:GetParent() == Minimap, "Anchor the button to the map")
launcher:Click()
pump(30)
assert(find(UIParent, "Greeting panel"), "Left-click should open Settings")
launcher:_Fire("OnClick", "RightButton")
pump(30)
assert(find(UIParent, "Running · Shows how long you have played this session"), "Right-click should open Plugins")
launcher:Click()
pump(10)
assert(find(UIParent, "Greeting panel"), "Return to Settings")
launcher:Click()
pump(10)
assert(not find(UIParent, "Greeting panel"), "A second left-click should close the window")
print("Launcher: minimap parent, both clicks and close passed")

local slot, toggle, host = button("Debuffs"):GetParent():GetChildren()
assert(slot:GetAttribute("action") == 1 and slot:GetAttribute("type") == "action")
local container = assert(host:GetChildren())
assert(container.owner == "player" and container.filter == "HARMFUL" and container.limit == 3 and container.active)
toggle:Click()
pump(10)
assert(not container.active, "Disable player auras")
toggle:Click()
pump(10)
assert(host:GetChildren() == container and container.active, "Reuse the container when enabling debuffs")

local originalGUID, originalHealth, originalMax = UnitGUID, UnitHealth, UnitHealthMax
local guid, hp, maximum = "Creature-A", 61, 100
UnitGUID = function(u) if u == "target" then return guid end return originalGUID(u) end
UnitHealth = function(u) if u == "target" then return hp end return originalHealth(u) end
UnitHealthMax = function(u) if u == "target" then return maximum end return originalMax(u) end
local function findBar(parent)
    for _, frame in ipairs({parent:GetChildren()}) do
        if frame._kind == "StatusBar" and frame:GetValue() == hp then return frame end
        local found = findBar(frame)
        if found then return found end
    end
end
MOCK_UNITS.target = {}
MOCK_Fire("PLAYER_TARGET_CHANGED")
pump(12)
local bar = assert(findBar(UIParent))
assert(bar._max == maximum and bar:GetParent():IsShown())
guid, hp, maximum = "Creature-B", 34, 200
MOCK_Fire("PLAYER_TARGET_CHANGED")
pump(12)
assert(bar:GetValue() == hp and bar._max == maximum, "Refresh both values on target switch")
MOCK_UNITS.target = nil
MOCK_Fire("PLAYER_TARGET_CHANGED")
pump(12)
assert(not bar:GetParent():IsShown(), "Hide the target HUD when clearing the target")
UnitGUID, UnitHealth, UnitHealthMax = originalGUID, originalHealth, originalMax
print("Combat HUD: action attributes, debuffs and target swap passed")
