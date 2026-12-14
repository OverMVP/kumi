import { createAuraContainer, readProcessedAuraTypes, setDevViewTiming, type Frame } from "@kumi/wow";

declare function loadstring(this: void, code: string): (this: void) => void;
declare function error(this: void, message: string): never;
declare function policyParent(this: void): Frame;
declare function checkPolicies(this: void): void;

loadstring(`
local calls = {}
local time = 0
function GetTime() return time end
local function noop() end
local frame = {
    SetEnabled = noop, Hide = noop, SetSize = noop, SetPoint = noop,
    ClearAllPoints = noop,
    AddAuraGroup = function(self, key, filter, opts)
        local first = {}
        opts.initializeFrame(first)
        opts.initializeFrame(first)
        for i = 2, opts.maxFrameCount do opts.initializeFrame({}) end
        time = time + 0.003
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
        anchor: "TOPLEFT",
        processAura: true,
        gap: 1,
        size: 12,
        groups: [
            {
                key: "buffs",
                filter: "HELPFUL",
                maxFrameCount: 6,
                initializeFrame: () => undefined,
                candidateFilters: types ? { processedAuraType: types.buff } : undefined,
            },
        ],
    });
}
let attributed = false;
setDevViewTiming((label, elapsed) => {
    attributed = label === "Aura registration / buffs / buttons 6" && elapsed === 3;
});
const display = create();
setDevViewTiming();
if (!attributed) error("Count only newly initialized native frames in the measured group");
if (!display.ok) error("container failed");
if (!display.value.setProcessingPolicy(true).ok || !display.value.setProcessingPolicy(false).ok) error("toggle failed");
checkPolicies();
if (!create().ok) error("missing policy should preserve native filters");
