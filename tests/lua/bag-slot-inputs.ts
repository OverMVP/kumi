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

declare function fakeFrame(this: void, level: number): Frame;
declare function fakeButton(this: void, index: number): FakeButton;
declare function fakeLockdown(this: void, locked: boolean): void;
declare function fakeButtonCount(this: void): number;

loadstring(`
    local frames = {}
    local locked = false
    function InCombatLockdown() return locked end
    function fakeLockdown(value) locked = value end
    function fakeButtonCount() return #frames end
    function fakeButton(index) return frames[index] end
    function fakeFrame(level)
        return {
            level = level,
            IsForbidden = function() return false end,
            IsProtected = function() return false, false end,
            GetFrameLevel = function(self) return self.level end,
        }
    end
    function CreateFrame(kind, name, parent, template, id)
        assert(not locked, "Native ItemButtons may not be created during lockdown")
        local frame = fakeFrame(0)
        frame.id = id
        frame.parent = parent
        frame.shown = false
        frame.SetID = function(self, value) self.id = value end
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

const pool = createBagSlotInputPool(fakeFrame(5));
const first = fakeFrame(20);
const second = fakeFrame(40);
const warm = pool.warm(2, 2);
check(warm.ok && warm.value && fakeButtonCount() === 2, "Bag capacity prepares both native buttons");
const prepared = fakeButton(1);
check(prepared.id === 1 && prepared.parent.id === 2 && prepared.parent.alpha === 0, "Stock click reads the fixed identity, JSX owns paint");
const place = pool.place(2, 1, first, true);
check(place.ok && place.value && prepared.host === first && prepared.level === 21 && prepared.item && prepared.mouseClick,
    "The native button covers the live slot and follows the mouse-capable frame level");
const protect = pool.place(2, 1, first, true, false);
check(protect.ok && protect.value && !prepared.mouseClick && prepared.mouseMotion, "A protected slot keeps tooltip motion without native clicks");
fakeLockdown(true);
const deferred = pool.place(2, 1, second, true);
check(deferred.ok && !deferred.value && prepared.host === first, "A prepared slot is not rebound in combat");
const growth = pool.warm(2, 3);
check(growth.ok && !growth.value && fakeButtonCount() === 2, "Combat does not grow the pool");
const hidden = pool.hide(2, 1, first);
check(hidden.ok && hidden.value && !prepared.shown && prepared.host === first, "Unprotected input can be hidden during combat without reanchoring");
fakeLockdown(false);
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
print("bag-slot-inputs: " + checks + " checks passed");
