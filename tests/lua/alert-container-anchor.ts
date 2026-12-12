import { createRuntime } from "../../src/runtime";
import { createNativeAlertContainerAnchor } from "../../wow/alert-container-anchor";
import type { Frame } from "../../wow/frames";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function makeFrame(this: void): Frame;
declare function makeStack(this: void): Frame;
declare function stackPosition(this: void, stack: Frame, position: Frame): boolean;
declare function moveStack(this: void, stack: Frame, position: Frame): void;
declare function destroyNextLayout(this: void): void;
declare function mockCombat(this: void, locked: boolean): void;
declare function mockRegen(this: void): void;

loadstring(`
    local locked, onRegen, failLayout = false, nil, false
    function InCombatLockdown() return locked end
    function mockCombat(value) locked = value end
    function mockRegen() locked = false; if onRegen then onRegen() end end
    function destroyNextLayout() failLayout = true end
    local methods = {
        IsForbidden = function() return false end,
        IsProtected = function() return false end,
        IsObjectType = function(_, kind) return kind == "Frame" end,
        SetScript = function(_, _, callback) onRegen = callback end,
        RegisterEvent = function() end,
        UnregisterEvent = function() end,
    }
    function makeFrame() return setmetatable({}, { __index = methods }) end
    CreateFrame = makeFrame
    function makeStack()
        local stack = makeFrame()
        stack.baseAnchorFrame, stack.position = stack, stack
        stack.SetBaseAnchorFrame = function(self, target)
            assert(not locked, "Never change the alert stack during lockdown")
            self.baseAnchorFrame = target
        end
        stack.UpdateAnchors = function(self)
            if failLayout then failLayout = false; error("Simulated layout failure") end
            self.position = self.baseAnchorFrame
        end
        return stack
    end
    function stackPosition(stack, position)
        return stack.baseAnchorFrame == position and stack.position == position
    end
    function moveStack(stack, frame) stack:SetBaseAnchorFrame(frame); stack:UpdateAnchors() end
`)();

function check(this: void, condition: boolean, problem: string) {
    if (!condition) error(problem);
}

const runtime = createRuntime(() => () => {}, undefined, protect);
const owner = runtime.scope();
const stack = makeStack();
const carrier = makeFrame();
const other = makeFrame();
const bound = createNativeAlertContainerAnchor(owner, stack);
if (!bound.ok || bound.value === undefined) error("The native alert anchor did not bind");
const anchor = bound.value;

mockCombat(true);
const postponed = anchor.set(carrier);
check(postponed.ok && !postponed.value && stackPosition(stack, stack), "Combat defers the initial native write");
mockRegen();
const positioned = anchor.set(carrier);
check(positioned.ok && positioned.value && stackPosition(stack, carrier), "The native stack lays out at the carrier");
const competingOwner = runtime.scope();
const competing = createNativeAlertContainerAnchor(competingOwner, stack);
if (!competing.ok || competing.value === undefined) error("Could not request an independent anchor");
const busy = competing.value.set(other);
check(busy.ok && !busy.value && stackPosition(stack, carrier), "Another owner cannot replace an active lease");
competingOwner.dispose();
destroyNextLayout();
const failed = anchor.set(other);
check(!failed.ok && stackPosition(stack, carrier), "A failed move rolls back to the last position");
destroyNextLayout();
const failedRelease = anchor.set();
check(!failedRelease.ok, "A partial restore reports the layout error");
const restored = anchor.set();
check(restored.ok && restored.value && stackPosition(stack, stack), "A second release repairs an interrupted native layout");

anchor.set(carrier);
moveStack(stack, other);
anchor.set();
check(stackPosition(stack, other), "Releasing the lease preserves an anchor subsequently assigned by another owner");
anchor.set(carrier);
mockCombat(true);
owner.dispose();
check(stackPosition(stack, carrier), "Disposal in combat defers the native write");
mockRegen();
check(stackPosition(stack, other), "After combat the latest original base is restored");

const finalOwner = runtime.scope();
const finalBinding = createNativeAlertContainerAnchor(finalOwner, stack);
if (!finalBinding.ok || finalBinding.value === undefined) error("Could not bind after the original owner disposed");
finalBinding.value.set(carrier);
destroyNextLayout();
finalOwner.dispose();
check(stackPosition(stack, other), "Disposal retries a partial restore even when combat is not active");
print("alert-container-anchor: all checks passed");
