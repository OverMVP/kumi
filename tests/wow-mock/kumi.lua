-- Widget methods Kumi reads that the general mock does not answer.
local index = getmetatable(CreateFrame("Frame")).__index
local Object
for slot = 1, 20 do
    local name, value = debug.getupvalue(index, slot)
    if name == nil then break end
    if name == "Object" then Object = value end
end
assert(Object, "mock Object table not found")
function Object:IsAnchoringSecret() return false end
function Object:IsAnchoringRestricted() return false end
function Object:CanChangeProtectedState() return true end
