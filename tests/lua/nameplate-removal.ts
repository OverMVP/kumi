import { createRuntime } from "../../src/runtime";
import { ok } from "@kumi/core";
import { ref } from "@kumi/state";
import { ownedMap } from "../../src/owned-collections";
import { withReactiveScope } from "../../src/reactive-scope";
import { installAppUi } from "../../wow/app-ui";
import { createEvents } from "../../wow/events";
import { createNameplatesDriver, type NameplatesDriverSlot } from "../../wow/nameplates-driver";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function setNameplateMapping(this: void, mapped: boolean): void;
declare function addBurstUnit(this: void, unit: string): void;
declare function nativeNameplateAdded(this: void, unit: string): void;
declare function nameplateHostReads(this: void): number;
declare function nameplateEnumerations(this: void): number;

loadstring(`
local stock = {
    unit = "nameplate1",
    IsForbidden = function() return false end,
    IsProtected = function() return false end,
}
local base = {
    UnitFrame = stock,
    GetUnit = function() return "nameplate1" end,
    IsForbidden = function() return false end,
}
local mapped = false
local burst = {}
local enumerated = 0
local hostReads = 0
function nameplateHostReads() return hostReads end
function addBurstUnit(unit)
    burst[unit] = {
        UnitFrame = { unit = unit, IsForbidden = stock.IsForbidden, IsProtected = stock.IsProtected },
        GetUnit = function() hostReads = hostReads + 1; return unit end,
        IsForbidden = base.IsForbidden,
    }
end
function setNameplateMapping(value) mapped = value end
function nameplateEnumerations() return enumerated end
C_NamePlate = {
    GetNamePlates = function() enumerated = enumerated + 1; return {} end,
    GetNamePlateForUnit = function(unit)
        if mapped and (unit == "nameplate1" or unit == "target") then return base end
        return burst[unit]
    end,
}
InCombatLockdown = function() return false end
NamePlateDriverFrame = {
    IsForbidden = stock.IsForbidden,
    IsProtected = stock.IsProtected,
    OnNamePlateAdded = function() end,
    OnNamePlateRemoved = function() end,
    UpdateNamePlateOptions = function() end,
}
function hooksecurefunc(target, method, hook)
    local original = target[method]
    target[method] = function(...)
        original(...)
        hook(...)
    end
end
function nativeNameplateAdded(unit) NamePlateDriverFrame:OnNamePlateAdded(unit) end
UnitNameplateShowsWidgetsOnly = function() return false end
UnitIsGameObject = function() return false end
UnitIsUnit = function() return false end
`)();

let advance: ((this: void) => void) | undefined;
let burstReads = 0;
const runtime = createRuntime(() => () => {}, undefined, protect, {
    driver: {
        nowMs: () => 0,
        start: step => {
            advance = () => { step(); };
            return () => { advance = undefined; };
        },
    },
});
const scope = runtime.scope();
const listeners = ownedMap<string, (this: void, event: string, unit: string) => void>();
installAppUi(runtime, scope, createEvents((_owner, event, handler) => {
    listeners.set(event, handler as unknown as (this: void, event: string, unit: string) => void);
    return () => { listeners.delete(event); };
}), {} as Parameters<typeof installAppUi>[3]);

const setup = withReactiveScope(scope, () => createNameplatesDriver<string, NameplatesDriverSlot<string>, string>({
    createSlot: index => ({
        index, unit: ref<string | undefined>(undefined), identity: ref<string | undefined>(undefined),
        shown: ref(false), paintRevision: ref(0), release: () => {},
    }),
    readIdentity: unit => {
        if (unit !== "nameplate1") burstReads += 1;
        return ok(unit);
    },
    readVisualData: unit => ok(unit),
    bindVisual: () => {},
}, { poolSize: 0 }));
if (!setup.ok) error(setup.reason);
const driver = setup.value;

function emit(event: string, unit = "nameplate1") {
    const handler = listeners.get(event);
    if (handler === undefined) error("Driver did not observe " + event);
    handler(event, unit);
}

function settle() {
    for (let frame = 0; frame < 8 && advance !== undefined; frame++) advance();
}

function expectKnown(expected: boolean, message: string) {
    const state = driver.inspectTarget();
    if (!state.includes("known " + String(expected))) error(message + ": " + state);
}

driver.activate();
settle();
const startupEnumerations = nameplateEnumerations();

// ADD precedes a stale REMOVE while the new plate is still waiting for a visual.
// Enumeration never lists the token, but the client mapping confirms it.
emit("NAME_PLATE_UNIT_ADDED");
emit("NAME_PLATE_UNIT_REMOVED");
setNameplateMapping(true);
settle();
if (nameplateEnumerations() !== startupEnumerations) error("Single nameplate ADD/REMOVE enumerated the pack");
expectKnown(true, "A stale removal deleted a pending addition");

setNameplateMapping(false);
const beforeRemoval = nameplateEnumerations();
emit("NAME_PLATE_UNIT_REMOVED");
settle();
if (nameplateEnumerations() !== beforeRemoval) error("Confirmed removal enumerated the pack");
setNameplateMapping(true);
expectKnown(false, "A confirmed removal left the token pending");

emit("NAME_PLATE_UNIT_ADDED");
setNameplateMapping(false);
emit("NAME_PLATE_UNIT_REMOVED");
emit("NAME_PLATE_UNIT_ADDED");
settle();
setNameplateMapping(true);
expectKnown(true, "An older removal callback deleted a newer addition");

const beforeBurst = nameplateEnumerations();
for (let index = 2; index <= 41; index++) {
    const unit = "nameplate" + String(index);
    addBurstUnit(unit);
    nativeNameplateAdded(unit);
}
if (nameplateHostReads() !== 0) error("Native ADD read hosts synchronously while no visual could attach");
for (let frame = 0; frame < 5; frame++) {
    const before = burstReads;
    advance?.();
    if (burstReads - before > 8) error("A burst exceeded the nameplate discovery budget");
}
if (burstReads !== 40 || nameplateHostReads() !== 40 || nameplateEnumerations() !== beforeBurst) {
    error("Budgeted burst counts: identities " + String(burstReads) + ", full host reads " + String(nameplateHostReads())
        + ", full scans " + String(nameplateEnumerations() - beforeBurst));
}

scope.dispose();
print("nameplate removal: pending ADD, confirmed removal, superseded REMOVE, bounded 40-unit burst");
