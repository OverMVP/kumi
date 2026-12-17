-- Run against the starter assembled from the guides by check-starter.mjs.
local pump = ...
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
    error("Missing review indicator")
end

SlashCmdList.KUMI_KUMICHECK("")
pump(30)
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
SlashCmdList.KUMI_KUMICHECK("")
pump(30)
print("Starter components: draft, disclosure, keyed reorder, visibility and removal passed")
