import { createAuraContainer, readProcessedAuraTypes, type Frame } from "@kumi/wow";

declare function loadstring(this: void, code: string): (this: void) => void;
declare function error(this: void, message: string): never;
declare function policyParent(this: void): Frame;
declare function checkPolicies(this: void): void;

loadstring(`
local calls = {}
local function noop() end
local frame = {
    SetEnabled = noop, Hide = noop, SetSize = noop, SetPoint = noop,
    ClearAllPoints = noop,
    AddAuraGroup = function(self, key, filter, opts)
        if self.SetAuraProcessingPolicy then
            assert(calls[1] == 1 and opts.candidateFilters.processedAuraType == 13)
        else
            assert(opts.candidateFilters == nil)
        end
    end,
    SetFlowLayoutAnchorPoint = noop, SetFlowLayoutGrowthDirection = noop,
    SetAuraProcessingPolicy = function(self, policy, opts)
        assert(type(opts) == "table")
        table.insert(calls, policy)
    end,
    SetUnit = function(self) table.insert(calls, "unit") end,
}
function policyParent() return {} end
function CreateFrame() return frame end
AnchorUtil = { FlowDirection = { Right = 1, Down = 2 } }
CustomAuraContainerAuraProcessingPolicy = { ProcessAura = 1, None = 0 }
AuraUtil = { AuraUpdateChangedType = { Buff = 13, Debuff = 8, Dispel = 22 } }
function checkPolicies()
    assert(table.concat(calls, ",") == "1,unit,0")
    CustomAuraContainerAuraProcessingPolicy = nil
    frame.SetAuraProcessingPolicy = nil
end
`)();

function create() {
    const types = readProcessedAuraTypes();
    return createAuraContainer(policyParent(), {
        anchor: "TOPLEFT", processAura: true, gap: 1, size: 12,
        groups: [{ key: "buffs", filter: "HELPFUL", maxFrameCount: 6, initializeFrame: () => undefined,
            candidateFilters: types ? { processedAuraType: types.buff } : undefined }],
    });
}
const display = create();
if (!display.ok) error("container failed");
if (!display.value.setProcessingPolicy(true).ok || !display.value.setProcessingPolicy(false).ok) error("toggle failed");
checkPolicies();
if (!create().ok) error("missing policy should preserve native filters");
