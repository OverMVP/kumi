import { ownedArray } from "@kumi/core";
import { captureFrameEvents, indexFrameEvents, removeCapturedFrameEvents, restoreFrameEvents, type FrameEventSource } from "@kumi/wow";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function createEventSource(this: void, rejectedOperation?: "read" | "remove" | "restore"): FrameEventSource;
declare function mockEventIndex(this: void, first?: FrameEventSource, second?: FrameEventSource): void;

loadstring(`
function createEventSource(rejectedOperation)
    local subscriptions = {}
    return {
        IsEventRegistered = function(self, event)
            if rejectedOperation == "read" then error("Unreadable subscriptions") end
            local filters = subscriptions[event]
            if filters then return true, filters[1], filters[2] end
        end,
        RegisterEvent = function(self, event)
            subscriptions[event] = {}
            return true
        end,
        RegisterUnitEvent = function(self, event, first, second)
            if rejectedOperation == "restore" then error("Registration rejected") end
            subscriptions[event] = {first, second}
            return true
        end,
        UnregisterEvent = function(self, event)
            if rejectedOperation == "remove" then error("Unregister rejected") end
            subscriptions[event] = nil
        end,
    }
end

function mockEventIndex(first, second)
    if not first then
        GetFramesRegisteredForEvent = nil
        return
    end
    GetFramesRegisteredForEvent = function(event)
        if event == "UNIT_HEALTH" then return first, second end
        if event == "PLAYER_ENTERING_WORLD" then return first end
    end
end
`)();

const frame = createEventSource();
frame.RegisterUnitEvent("UNIT_HEALTH", "player", "pet");
frame.RegisterEvent("PLAYER_ENTERING_WORLD");
frame.RegisterEvent("PLAYER_REGEN_ENABLED");

const events = ownedArray<string>();
events.push("UNIT_HEALTH", "PLAYER_ENTERING_WORLD", "UNIT_POWER_UPDATE");
const otherFrame = createEventSource();
const emptyFrame = createEventSource();
otherFrame.RegisterUnitEvent("UNIT_HEALTH", "party1");
const frames = ownedArray([frame, otherFrame, emptyFrame]);
if (indexFrameEvents(frames, events) !== undefined) error("A client without enumeration must use direct capture");
mockEventIndex(frame, otherFrame);
const indexed = indexFrameEvents(frames, events);
const indexedEvents = indexed?.get(frame);
if (indexedEvents?.length !== 2 || indexed?.get(otherFrame)?.[0] !== "UNIT_HEALTH" || indexed?.get(emptyFrame)?.length !== 0) {
    error("Event enumeration must keep all applicable events and empty frame entries");
}
const indexedSnapshot = captureFrameEvents(frame, indexedEvents);
if (!indexedSnapshot.ok || indexedSnapshot.value[0]?.first !== "player" || indexedSnapshot.value[0]?.second !== "pet") {
    error("Indexed capture must still read the actual unit filters");
}
const captured = captureFrameEvents(frame, events);
if (!captured.ok) error("Capture failed");
if (!removeCapturedFrameEvents(frame, captured.value).ok) error("Removal failed");
const [registeredDuringReplacement] = frame.IsEventRegistered("UNIT_HEALTH");
if (registeredDuringReplacement !== undefined) error("The replaced subscription survived");
const [unrelatedRegistration] = frame.IsEventRegistered("PLAYER_REGEN_ENABLED");
if (unrelatedRegistration !== true) error("An unrelated subscription was removed");

frame.RegisterUnitEvent("UNIT_HEALTH", "target");
if (!restoreFrameEvents(frame, captured.value).ok) error("Restore failed");
const [registered, first, second] = frame.IsEventRegistered("UNIT_HEALTH");
if (registered !== true || first !== "player" || second !== "pet") error("The original unit filters were lost");
const [ordinary, ordinaryFirst] = frame.IsEventRegistered("PLAYER_ENTERING_WORLD");
if (ordinary !== true || ordinaryFirst !== undefined) error("The ordinary registration was lost");

if (captureFrameEvents(createEventSource("read"), events).ok) error("A native read error escaped the Result contract");
const blockedRemoval = createEventSource("remove");
blockedRemoval.RegisterEvent("PLAYER_ENTERING_WORLD");
const blockedSnapshot = captureFrameEvents(blockedRemoval, events);
if (!blockedSnapshot.ok) error("Failed to prepare the blocked removal");
if (removeCapturedFrameEvents(blockedRemoval, blockedSnapshot.value).ok) error("A native removal error escaped the Result contract");
if (restoreFrameEvents(createEventSource("restore"), captured.value).ok) error("A native registration error escaped the Result contract");

print("native-frame-events: preserved both unit filters, ordinary registrations, and native errors");
