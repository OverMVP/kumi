import { createRuntime, ok } from "@kumi/core";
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
function setNameplateMapping(value) mapped = value end
C_NamePlate = {
    GetNamePlates = function() return {} end,
    GetNamePlateForUnit = function(unit)
        if mapped and (unit == "nameplate1" or unit == "target") then return base end
    end,
}
UnitNameplateShowsWidgetsOnly = function() return false end
UnitIsGameObject = function() return false end
UnitIsUnit = function() return false end
`)();

let advance: ((this: void) => void) | undefined;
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
    readIdentity: unit => ok(unit),
    readVisualData: unit => ok(unit),
    bindVisual: () => {},
}, { poolSize: 0 }));
if (!setup.ok) error(setup.reason);
const driver = setup.value;

function emit(event: string) {
    const handler = listeners.get(event);
    if (handler === undefined) error("Driver did not observe " + event);
    handler(event, "nameplate1");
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

// ADD precedes a stale REMOVE while the new plate is still waiting for a visual.
// Enumeration never lists the token, but the client mapping confirms it.
emit("NAME_PLATE_UNIT_ADDED");
emit("NAME_PLATE_UNIT_REMOVED");
setNameplateMapping(true);
settle();
expectKnown(true, "A stale removal deleted a pending addition");

setNameplateMapping(false);
emit("NAME_PLATE_UNIT_REMOVED");
settle();
setNameplateMapping(true);
expectKnown(false, "A confirmed removal left the token pending");

emit("NAME_PLATE_UNIT_ADDED");
setNameplateMapping(false);
emit("NAME_PLATE_UNIT_REMOVED");
emit("NAME_PLATE_UNIT_ADDED");
settle();
setNameplateMapping(true);
expectKnown(true, "An older removal callback deleted a newer addition");

scope.dispose();
print("nameplate removal: pending ADD, confirmed removal, superseded REMOVE");
