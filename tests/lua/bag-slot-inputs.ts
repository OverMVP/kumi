import { ownedArray } from "../../src/owned-collections";
import { createBagSlotInputPool } from "../../wow/bag-slot-inputs";
import type { Frame } from "../../wow/frames";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;

interface FakeButton {
    readonly id: number;
    readonly parent: { readonly id: number; readonly alpha: number };
    readonly host?: Frame;
    readonly level: number;
    readonly shown: boolean;
    readonly mouseClick: boolean;
    readonly mouseMotion: boolean;
    readonly item: boolean;
}

declare function fakeFrame(this: void, level: number, protectedFrame?: boolean): Frame;
declare function fakeProtectButton(this: void, index: number, locked: boolean): void;
declare function fakeButton(this: void, index: number): FakeButton;
declare function fakeLockdown(this: void, locked: boolean): void;
declare function fakeClick(this: void, index: number, button?: string, mode?: string, payload?: boolean): void;
declare function stockClicks(this: void): number;
declare function fakeButtonCount(this: void): number;
declare function fakeHover(this: void, index: number, enter: boolean): void;

loadstring(`
    local frames = {}
    local locked = false
    function InCombatLockdown() return locked end
    function fakeLockdown(value) locked = value end
    function fakeButtonCount() return #frames end
    function fakeButton(index) return frames[index] end
    function fakeHover(index, enter)
        local button = frames[index]
        local handler = button[enter and "OnEnter" or "OnLeave"]
        if handler then handler(button) end
    end
    function fakeProtectButton(index, locked) frames[index].protected = locked end
    function fakeFrame(level, protectedFrame)
        return {
            level = level,
            protected = protectedFrame,
            IsForbidden = function() return false end,
            IsProtected = function(self) return self.protected == true, false end,
            GetFrameLevel = function(self) return self.level end,
        }
    end

    local current, cursor, clicks
    clicks = 0
    function IsModifiedClick(action) return action == current end
    function GetCursorInfo() if cursor then return "item", 42 end end
    function stockClicks() return clicks end
    function fakeClick(index, key, mode, payload)
        local button = fakeButton(index)
        current, cursor = mode or "DRESSUP", payload
        button:OnModifiedClick(key or "LeftButton")
        current, cursor = nil, false
    end
    function builtinClick(self, key)
        assert(self == fakeButton(9) or self == fakeButton(10))
        assert(key == "LeftButton" or key == "RightButton")
        clicks = clicks + 1
    end

    function CreateFrame(kind, name, parent, template, id)
        assert(not locked, "Native ItemButtons may not be created during lockdown")
        local frame = fakeFrame(0)
        frame.id = id
        frame.parent = parent
        frame.shown = false
        frame.SetID = function(self, value) self.id = value end
        frame.HookScript = function(self, script, handler) self[script] = handler end
        frame.SetAlpha = function(self, value) self.alpha = value end
        frame.SetFrameLevel = function(self, value) self.level = value end
        frame.SetAllPoints = function(self, host) self.host = host end
        frame.ClearAllPoints = function(self) self.host = nil end
        frame.Show = function(self) self.shown = true end
        frame.Hide = function(self) self.shown = false end
        frame.SetHasItem = function(self, value) self.item = value end
        frame.SetMouseClickEnabled = function(self, value) self.mouseClick = value end
        frame.SetMouseMotionEnabled = function(self, value) self.mouseMotion = value end
        if kind == "ItemButton" then
            assert(template == "ContainerFrameItemButtonTemplate")
            frame.OnModifiedClick = builtinClick
            frames[#frames + 1] = frame
        end
        return frame
    end
`)();

let checks = 0;
function check(condition: boolean, message: string) {
    checks += 1;
    if (!condition) error(message);
}

loadstring(`
    Enum = { TooltipDataType = { Item = 0 } }
    TooltipDataProcessor = { AddTooltipPreCall = function(kind, callback)
        assert(kind==0 and not beforeItem)
        beforeItem = callback
    end }
    GameTooltip = fakeFrame(5)
    function GameTooltip:GetOwner() return self.owner end
    function GameTooltip_SuppressAutomaticCompareItem(tip) tip.suppressed = true end
    function comparisonSuppressed(owner)
        GameTooltip.owner = owner
        GameTooltip.suppressed = false
        assert(not beforeItem(GameTooltip, {}))
        return GameTooltip.suppressed
    end
`)();
const hover = ownedArray<string>();
const pool = createBagSlotInputPool(fakeFrame(5), (bag, slot, entered) => {
    hover.push(String(bag) + ":" + String(slot) + ":" + String(entered));
}, { suppressAutomaticComparison: true });
const first = fakeFrame(20);
const second = fakeFrame(40);
const warm = pool.warm(2, 2);
check(warm.ok && warm.value && fakeButtonCount() === 2, "Bag capacity prepares both native buttons");
const prepared = fakeButton(1);
check(prepared.id === 1 && prepared.parent.id === 2 && prepared.parent.alpha === 0, "Stock click reads the fixed identity, JSX owns paint");
const place = pool.place(2, 1, first, true);
check(place.ok && place.value && prepared.host === first && prepared.level === 21 && prepared.item && prepared.mouseClick,
    "The native button covers the live slot and follows the mouse-capable frame level");
loadstring(`
    assert(comparisonSuppressed(fakeButton(1)))
    assert(not comparisonSuppressed(fakeButton(2)) and not comparisonSuppressed({}))
    local other = fakeFrame(5)
    other.GetOwner = function() return fakeButton(1) end
    beforeItem(other, {})
    assert(not other.suppressed)
`)();
fakeHover(1, true);
check(hover[0] === "2:1:true", "Hover reports the physical item button");
const protect = pool.place(2, 1, first, true, false);
fakeHover(1, true);
check(hover.length === 2 && hover[1] === "2:1:false", "Disabling clicks clears hover and rejects further enters");
check(protect.ok && protect.value && !prepared.mouseClick && prepared.mouseMotion, "A protected slot keeps tooltip motion without native clicks");
fakeLockdown(true);
const duringCombat = pool.place(2, 1, second, true);
check(duringCombat.ok && duringCombat.value && prepared.host === second && prepared.mouseClick,
    "A prepared ordinary item button stays clickable when rebound in combat");
const protectedHost = fakeFrame(60, true);
check(pool.canRelayout(), "Prepared ordinary inputs allow filtering during combat");
const deferredHost = pool.place(2, 1, protectedHost, true);
check(deferredHost.ok && !deferredHost.value && prepared.host === second,
    "An ordinary item button does not move onto a protected host during combat");
fakeProtectButton(1, true);
const deferredButton = pool.place(2, 1, first, true);
check(deferredButton.ok && !deferredButton.value && prepared.host === second, "A protected input stays untouched during combat");
check(!pool.canRelayout(), "A placed protected input keeps its position while filtering during combat");
fakeProtectButton(1, false);
const growth = pool.warm(2, 3);
check(growth.ok && !growth.value && fakeButtonCount() === 2, "Combat does not grow the pool");
fakeHover(1, true);
const hidden = pool.hide(2, 1, second);
fakeHover(1, false);
check(hover.length === 4 && hover[3] === "2:1:false", "Hiding the input clears hover without a duplicate leave");
check(hidden.ok && hidden.value && !prepared.shown && prepared.host === second, "Unprotected input can be hidden during combat without reanchoring");
fakeLockdown(false);
loadstring("assert(not comparisonSuppressed(fakeButton(1)))")();
const remount = pool.place(2, 1, second, false);
check(remount.ok && remount.value && !prepared.item && prepared.mouseClick && prepared.host === second,
    "After combat the same native button can be reused as an empty drop target");
const stale = pool.hide(2, 1, first);
check(stale.ok && stale.value && prepared.shown && prepared.host === second, "An old JSX host cannot steal a live binding");
const shrunk = pool.warm(2, 0);
check(shrunk.ok && shrunk.value && !prepared.shown && prepared.host === undefined, "A bag capacity loss releases the physical slots");
const grown = pool.warm(2, 3);
check(grown.ok && grown.value && fakeButtonCount() === 3, "Growth reuses previously prepared stock ItemButtons");
const clear = pool.clear();
check(clear.ok && clear.value, "The module can release all anchors");
const limited = pool.warm(3, 5, 2);
check(limited.ok && !limited.value && pool.capacity(3) === 2 && fakeButtonCount() === 5, "A warm budget limits new frames");
const finish = pool.warm(3, 5, 3);
check(finish.ok && finish.value && pool.capacity(3) === 5 && fakeButtonCount() === 8, "Later frames finish the same pool");
const standard = createBagSlotInputPool(fakeFrame(5));
standard.warm(1, 1);
standard.place(1, 1, first, true);
loadstring("assert(not comparisonSuppressed(fakeButton(9)))")();
let previews = 0;
const fitting = createBagSlotInputPool(fakeFrame(5), undefined, {
    onPreview: (bag, slot) => {
        check(bag === 0 && slot === 1, "Dressing uses physical coordinates");
        previews++;
        if (previews === 3) error("Unavailable preview");
        return previews === 1 || previews === 4;
    },
});
fitting.warm(0, 1);
fitting.place(0, 1, first, true);
fakeClick(10);
check(previews === 1 && stockClicks() === 0, "One accepted dress-up click consumes only its stock preview");
fakeClick(10);
fakeClick(10);
check(previews === 3 && stockClicks() === 2, "Decline and errors return to the original button method");
fakeClick(10, "RightButton");
fakeClick(10, "LeftButton", "CHATLINK");
fakeClick(10, "LeftButton", "SPLITSTACK");
fakeClick(10, "LeftButton", "DRESSUP", true);
fakeLockdown(true);
fakeClick(10);
check(previews === 4 && stockClicks() === 6, "The owner can accept a combat preview");
fakeClick(10);
check(previews === 5 && stockClicks() === 7, "A declined combat preview returns to the template once");
fakeLockdown(false);
fitting.place(0, 1, first, false);
fakeClick(10);
fitting.place(0, 1, first, true, false);
fakeClick(10);
fitting.place(0, 1, first, true);
fitting.clear();
fakeClick(10);
fakeClick(9);
check(previews === 5 && stockClicks() === 11, "Other modifiers, disabled slots and other pools keep native clicks");
loadstring("assert(fakeButton(9).OnModifiedClick==builtinClick and not fakeButton(10).OnEnter)")();
print("bag-slot-inputs: " + checks + " checks passed");
