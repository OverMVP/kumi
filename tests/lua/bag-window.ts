import { createRuntime, scopeWith } from "../../src/runtime";
import type { Job } from "../../src/scheduler";
import { attachStockBagWindow, setStockBagsOpen } from "../../wow/bag-window";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function mockOwners(this: void, parked: boolean): boolean;
declare function mockCombat(this: void, locked: boolean): void;
declare function mockToggle(this: void): void;
declare function mockOtherAddon(this: void): void;

loadstring(`
    local locked, parking = false, nil
    local hooks = {}
    local function frame(parent)
        return {
            parent = parent, shown = false,
            IsForbidden = function() return false end,
            GetParent = function(self) return self.parent end,
            IsShown = function(self) return self.shown end,
            SetParent = function(self, owner)
                assert(not locked, "Never reparent stock bags during combat")
                self.parent = owner
            end,
            Hide = function(self) self.shown = false end,
            SetAllPoints = function() end,
        }
    end
    UIParent = frame()
    ContainerFrameContainer = frame(UIParent)
    ContainerFrame1 = frame(ContainerFrameContainer)
    ContainerFrameCombinedBags = frame(UIParent)
    function CreateFrame(_, _, parent)
        parking = frame(parent)
        return parking
    end
    function InCombatLockdown() return locked end
    function mockCombat(value) locked = value end
    function hooksecurefunc(name, cb) hooks[name] = cb end
    function OpenAllBags()
        ContainerFrameCombinedBags.shown = true
        if hooks.OpenAllBags then hooks.OpenAllBags() end
    end
    function CloseAllBags()
        ContainerFrameCombinedBags.shown = false
        if hooks.CloseAllBags then hooks.CloseAllBags() end
    end
    function ToggleAllBags()
        if ContainerFrameCombinedBags.shown then CloseAllBags() else OpenAllBags() end
        if hooks.ToggleAllBags then hooks.ToggleAllBags() end
    end
    function mockToggle() ToggleAllBags() end
    local foreign = frame(UIParent)
    function mockOtherAddon() ContainerFrame1:SetParent(foreign) end
    function mockOwners(parked)
        if parked then
            return ContainerFrameCombinedBags.parent == parking and ContainerFrame1.parent == parking
        end
        return ContainerFrameCombinedBags.parent == UIParent and ContainerFrame1.parent == foreign
    end
`)();

let pending: Job | undefined;
let posts = 0;
const runtime = createRuntime(() => () => {}, undefined, protect);
const owner = scopeWith(runtime.scope(), { nextTick: job => {
    pending = job;
    posts += 1;
} });
let calls = 0;
let shown = false;

function tick() {
    const job = pending;
    pending = undefined;
    job?.();
}

function check(this: void, condition: boolean, problem: string) {
    if (!condition) error(problem);
}

mockCombat(true);
const deferred = attachStockBagWindow(owner, () => {});
check(deferred.ok && deferred.value === undefined, "Combat defers native topology changes");
mockCombat(false);
const attached = attachStockBagWindow(owner, open => {
    shown = open;
    calls += 1;
});
if (!attached.ok || attached.value === undefined) error("Bag takeover did not attach");
const lease = attached.value;
check(mockOwners(true), "Combined and regular windows park below one hidden parent");
tick();
check(calls === 1 && !shown, "Stock local visibility is read on attach");
mockToggle();
check(posts === 2, "Nested native calls schedule a single publication");
tick();
check(calls === 2 && shown, "A stock toggle opens the Kumi window");
check(setStockBagsOpen(false).ok, "Closing uses the native bag command");
tick();
check(calls === 3 && !shown, "A stock close hides the Kumi window");
mockCombat(true);
const restoreLater = lease.restore();
check(restoreLater.ok && !restoreLater.value && mockOwners(true), "Restoration waits for combat");
mockCombat(false);
mockOtherAddon();
const restored = lease.restore();
check(restored.ok && restored.value && mockOwners(false), "Restoration respects the two original roots and newer ownership");
mockToggle();
tick();
check(calls === 3, "Restoration cancels the observation");
print("bag-window: 10 checks passed");
