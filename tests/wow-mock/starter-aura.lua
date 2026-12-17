AnchorUtil = { FlowDirection = { Right = 1, Down = 2 } }
local create = CreateFrame
function CreateFrame(kind, name, parent, template, ...)
    local frame = create(kind, name, parent, template, ...)
    if kind == "AuraContainer" and template == "CustomAuraContainerTemplate" then
        local function noop() end
        frame.SetFlowLayoutAnchorPoint = noop
        frame.SetFlowLayoutGrowthDirection = noop
        frame.SetFlowLayoutMaximumLineSize = noop
        frame.SetEnabled = function(self, on) self.active = on end
        frame.SetUnit = function(self, token) self.owner = token end
        frame.AddAuraGroup = function(self, key, filter, options)
            self.filter, self.limit = filter, options.maxFrameCount
        end
        frame.UpdateAllAuras = function(self) self.reads = (self.reads or 0) + 1 end
    end
    return frame
end
