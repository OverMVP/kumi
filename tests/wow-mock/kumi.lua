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
-- Empty stock action bars at login. Preserve bindings and range checks so reload tests can inspect them.
Enum.BagIndex = { Backpack = 0, Bag_1 = 1, Bag_2 = 2, Bag_3 = 3, Bag_4 = 4, ReagentBag = 5, Keyring = -2, Bank = -1 }
local rangeChecks = {}
function HasAction() return false end
C_ActionBar = {
    GetActionBarPage = function() return 1 end,
    GetExtraBarIndex = function() return 13 end,
    HasExtraActionBar = function() return false end,
    EnableActionRangeCheck = function(slot, enabled) rangeChecks[slot] = enabled end,
    HasAction = HasAction,
}
function IsKeyDown(key) return MOCK_PRESSED ~= nil and MOCK_PRESSED == key end
function GetCursorInfo() return nil end
function ActionButtonDown(index) MOCK_PRESSED = index end
function ActionButtonUp() MOCK_PRESSED = nil end
function MultiActionButtonDown(bar, index) MOCK_PRESSED = bar .. ":" .. index end
function MultiActionButtonUp() MOCK_PRESSED = nil end
function ClearOverrideBindings(owner) owner._overrides = nil end
function SetOverrideBindingClick(owner, priority, key, button, click)
    owner._overrides = owner._overrides or {}
    owner._overrides[key] = { priority, button, click }
end
function SecureHandler_StateOnAttributeChanged(self, key, value)
    self._lastAttribute = key
    self._lastValue = value
end
for i = 1, 10 do
    CreateFrame("CheckButton", "StanceButton" .. i, UIParent, "SecureActionButtonTemplate")
    CreateFrame("CheckButton", "PetActionButton" .. i, UIParent, "SecureActionButtonTemplate")
end
