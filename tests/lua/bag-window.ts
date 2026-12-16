import { createRuntime, scopeWith } from "../../src/runtime";
import type { Job } from "../../src/scheduler";
import { attachStockBagWindow, setStockBagsOpen } from "../../wow/bag-window";
import { attachStockCharacterBank, closeCharacterBank } from "../../wow/character-bank-window";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function mockOwners(this: void, parked: boolean, foreignOwner?: boolean): boolean;
declare function mockCombat(this: void, locked: boolean): void;
declare function mockToggle(this: void): void;
declare function mockBackpack(this: void): void;
declare function mockBagsAllowed(this: void, allowed: boolean): void;
declare function mockOtherAddon(this: void): void;
declare function mockBank(this: void, shown: boolean): void;
declare function mockHideBank(this: void): void;
declare function mockBankRoot(this: void): boolean;
declare function mockBankCloses(this: void): number;
declare function mockRegen(this: void): void;

loadstring(`
    local locked, parking = false, nil
    local hooks = {}
    local onRegen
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
            SetScript = function(_, _, callback) onRegen = callback end,
            RegisterEvent = function() end,
            UnregisterEvent = function() end,
        }
    end
    UIParent = frame()
    ContainerFrameContainer = frame(UIParent)
    ContainerFrame1 = frame(ContainerFrameContainer)
    ContainerFrameCombinedBags = frame(UIParent)
    function CreateFrame(_, _, parent)
        local created = frame(parent)
        if parent == ContainerFrameContainer then parking = created end
        return created
    end
    function InCombatLockdown() return locked end
    function mockCombat(value) locked = value end
    function mockRegen() locked = false; if onRegen then onRegen() end end
    function hooksecurefunc(name, cb) hooks[name] = cb end
    function OpenAllBags()
        ContainerFrameCombinedBags.shown = true
        ContainerFrame1.shown = true
        if hooks.OpenAllBags then hooks.OpenAllBags() end
    end
    function CloseAllBags()
        ContainerFrameCombinedBags.shown = false
        ContainerFrame1.shown = false
        if hooks.CloseAllBags then hooks.CloseAllBags() end
    end
    local bagsAllowed = true
    function ContainerFrame_AllowedToOpenBags() return bagsAllowed end
    function mockBagsAllowed(allowed) bagsAllowed = allowed end
    function ToggleAllBags()
        if bagsAllowed then
            if ContainerFrameCombinedBags.shown and ContainerFrame1.shown then CloseAllBags() else OpenAllBags() end
        end
        if hooks.ToggleAllBags then hooks.ToggleAllBags() end
    end
    function ToggleBackpack()
        if bagsAllowed then ContainerFrameCombinedBags.shown = not ContainerFrameCombinedBags.shown end
        if hooks.ToggleBackpack then hooks.ToggleBackpack() end
    end
    function mockToggle() ToggleAllBags() end
    function mockBackpack() ToggleBackpack() end
    local foreign = frame(UIParent)
    function mockOtherAddon() ContainerFrame1:SetParent(foreign) end
    function mockOwners(parked, foreignOwner)
        if parked then
            return ContainerFrameCombinedBags.parent == parking and ContainerFrame1.parent == (foreignOwner and foreign or parking)
        end
        return ContainerFrameCombinedBags.parent == UIParent and ContainerFrame1.parent == foreign
    end
    local bankCloses, viewing = 0, false
    BankFrame = frame(UIParent)
    Enum = { BankType = { Character = 0 } }
    C_Bank = {
        CanViewBank = function() return viewing end,
        CloseBankFrame = function() bankCloses = bankCloses + 1; viewing = false end,
    }
    function mockBank(shown) BankFrame.shown = shown; viewing = shown end
    function mockBankRoot() return BankFrame.parent == UIParent end
    function mockBankCloses() return bankCloses end
    function HideUIPanel(panel)
        panel:Hide()
        if hooks.HideUIPanel then hooks.HideUIPanel(panel) end
    end
    function mockHideBank() HideUIPanel(BankFrame) end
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
mockToggle();
tick();
mockBackpack();
tick();
check(calls === 5 && !shown, "The backpack binding closes an inventory opened by the all-bags binding");
mockBackpack();
tick();
mockToggle();
tick();
check(calls === 7 && !shown, "The all-bags binding closes an inventory opened by the backpack binding");
mockBackpack();
mockToggle();
tick();
check(calls === 7 && !shown, "Two different shortcuts in one tick leave a closed inventory closed");
mockToggle();
tick();
mockBackpack();
mockToggle();
tick();
check(calls === 8 && shown, "Two different shortcuts in one tick leave an open inventory open");
mockBagsAllowed(false);
mockBackpack();
mockToggle();
tick();
check(calls === 8 && shown, "A stock veto blocks both shortcuts while the inventory is open");
mockBagsAllowed(true);
check(setStockBagsOpen(false).ok, "An explicit close still closes all bags");
tick();
mockCombat(true);
const restoreLater = lease.restore();
check(restoreLater.ok && !restoreLater.value && mockOwners(true), "Restoration waits for combat");
mockCombat(false);
mockOtherAddon();
const restored = lease.restore();
check(restored.ok && restored.value && mockOwners(false), "Restoration respects the two original roots and newer ownership");
mockToggle();
tick();
check(calls === 9, "Restoration cancels the observation");

const bagOwner = runtime.scope();
const leased = attachStockBagWindow(bagOwner, () => error("Disposed bag owner received a toggle"));
check(leased.ok && leased.value !== undefined && mockOwners(true, true), "Bags can be leased again");
mockCombat(true);
check(bagOwner.dispose().ok && mockOwners(true, true), "Bag owner defers returning its frame");
mockRegen();
check(mockOwners(false), "Deferred restore respects the parents at the second attachment");

mockBank(true);
const displayed = attachStockCharacterBank(owner, closeCharacterBank);
check(displayed.ok && displayed.value === undefined && mockBankRoot(),
    "An active bank is left with Blizzard so parking cannot fire OnHide");
mockBank(false);
const bank = attachStockCharacterBank(owner, closeCharacterBank);
if (!bank.ok || bank.value === undefined) error("Bank did not attach");
check(!mockBankRoot() && mockBankCloses() === 0, "A closed bank can be parked without closing any interaction");
mockBank(true);
check(mockBankCloses() === 0, "The client can open a fresh banking session under the parked wrapper");
mockHideBank();
tick();
check(mockBankCloses() === 1, "The stock close request ends the character-bank interaction exactly once");
mockHideBank();
tick();
check(mockBankCloses() === 1, "A repeated hide does not close an inactive bank");
const bankRestored = bank.value.restore();
check(bankRestored.ok && bankRestored.value && mockBankRoot(), "The bank can be handed back to its stock parent");
const disposable = runtime.scope();
const ownedBank = attachStockCharacterBank(disposable, closeCharacterBank);
check(ownedBank.ok && ownedBank.value !== undefined && !mockBankRoot(), "The bank can be leased again");
mockCombat(true);
check(disposable.dispose().ok && !mockBankRoot(), "Disposal defers a protected restore while in combat");
mockRegen();
check(mockBankRoot(), "The stock bank is restored after combat even though its module scope is gone");
print("bag-window: checks passed");
