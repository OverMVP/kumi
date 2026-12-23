import type { Result } from "../../src/result";
import { withReactiveScope } from "../../src/reactive-scope";
import { createRuntime } from "../../src/runtime";
import { bindValue } from "../../src/bindings";
import { ref } from "../../src/reactivity";
import { observeWork } from "../../src/dev-work";
import { createWorkTrace } from "../../devtools/work";
import type { WoWEvent } from "../../wow/contract";
import { createEventDispatcher, type EventDispatcherFrame } from "../../wow/event-dispatcher";
import { installAppUi } from "../../wow/app-ui";
import { useEvents } from "../../wow/hooks";
import { createEvents } from "../../wow/events";
import { isSecret, type SecretValue } from "../../wow/native";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, code: string): (this: void) => void;
declare function frameCount(this: void): number;
declare function calls(this: void, event: WoWEvent, action: "register" | "unregister", ...units: string[]): number;
declare function rejectNext(this: void, kind: "partial" | "false", ...units: string[]): void;
declare function emit(this: void, event: WoWEvent, ...args: unknown[]): void;
declare function castWithSecret(this: void): void;
declare function expectCastArgs(this: void, ...args: unknown[]): void;
declare function exactCastDelivered(this: void): boolean;
declare function failHandler(this: void): void;
declare function reports(this: void): number;
declare function makeEventFrame(this: void): EventDispatcherFrame;
declare function collectgarbage(this: void, action: "collect" | "stop" | "restart" | "count"): number;

loadstring(`
    local frames, counts, pendingFailure, failGroup, errors, castDelivered = {}, {}, nil, nil, 0, false
    local secret = setmetatable({}, { __tostring = function() error("opaque error or payload") end })
    function issecretvalue(value) return value == secret end
    function geterrorhandler()
        return function(reason)
            assert(reason == secret)
            errors = errors + 1
            error("error reporter can throw too")
        end
    end
    function failHandler() error(secret) end
    function reports() return errors end
    function frameCount() return #frames end

    local function key(event, action, group) return event .. ":" .. action .. ":" .. group end
    local function countCall(event, action, group)
        local name = key(event, action, group)
        counts[name] = (counts[name] or 0) + 1
    end
    function calls(event, action, ...) return counts[key(event, action, table.concat({...}, ","))] or 0 end
    function rejectNext(kind, ...) pendingFailure, failGroup = kind, table.concat({...}, ",") end
    function makeEventFrame()
        local registered, script = {}, nil
        local frame = { registered = registered }
        function frame:SetScript(name, callback)
            assert(name == "OnEvent" and not script)
            script = callback
        end
        local function register(event, ...)
            local n, group = select("#", ...), table.concat({...}, ",")
            assert(n <= 2 and not registered[event])
            countCall(event, "register", group)
            local failure = group == failGroup and pendingFailure
            if failure then pendingFailure = nil end
            if failure == "false" then return false end
            registered[event] = {...}
            if failure == "partial" then error(secret) end
            return true
        end
        function frame:RegisterEvent(event) return register(event) end
        function frame:RegisterUnitEvent(event, ...)
            assert(select("#", ...) >= 1)
            return register(event, ...)
        end
        function frame:IsEventRegistered(event) return registered[event] ~= nil end
        function frame:UnregisterEvent(event)
            local units = assert(registered[event])
            registered[event] = nil
            countCall(event, "unregister", table.concat(units, ","))
            return true
        end
        function frame:emit(event, ...) script(self, event, ...) end
        frames[#frames + 1] = frame
        return frame
    end
    function emit(event, ...)
        local unit = ...
        for _, frame in ipairs(frames) do
            local units = frame.registered[event]
            if units and (#units == 0 or units[1] == unit or units[2] == unit) then
                frame:emit(event, ...)
            end
        end
    end
    function castWithSecret() emit("UNIT_SPELLCAST_START", "player", secret, 42, nil) end
    function exactCastDelivered() return castDelivered end
    function expectCastArgs(...)
        local unit, guid, spell, optional = ...
        assert(select("#", ...) == 4 and unit == "player" and guid == secret and spell == 42 and optional == nil)
        castDelivered = true
    end
`)();

function check(value: boolean, message: string) {
    if (!value) error(message);
}

function get<T>(result: Result<T>): T {
    if (!result.ok) return error(result.reason);
    return result.value;
}

const runtime = createRuntime(() => () => {}, undefined, protect);
const events = createEventDispatcher(makeEventFrame);
const root = runtime.scope();
const alreadyClosed = runtime.scope();
alreadyClosed.dispose();
const heartbeat = "PLAYER_ENTERING_WORLD";
check(!events.on(alreadyClosed, heartbeat, () => {}).ok, "reject disposed owners");
check(!events.on(root, heartbeat, () => {}, { coalesce: "frame" }).ok, "reject legacy coalesced payloads");
const secureEvent = "UNIT_PING_PIN_REMOVED" as WoWEvent;
check(!events.on(root, secureEvent, () => {}).ok
    && !events.on(root, secureEvent, () => {}, { unit: "player" }).ok
    && frameCount() === 0, "secure-only events never allocate or register a native dispatcher frame");
get(events.on(root, "UNIT_HEALTH", () => error("empty filter listened"), { units: [] }));
check(frameCount() === 0, "no eager frame or registration");

rejectNext("false");
check(!events.on(root, heartbeat, () => {}).ok, "ordinary native false is a failure");
check(frameCount() === 1 && calls(heartbeat, "register") === 1, "ordinary failure does not try unit registration");

const order: string[] = [];
const first = runtime.scope();
const removed = runtime.scope();
let addDuringDelivery = true;
get(events.on(first, heartbeat, (login, reload) => {
    check(login === false && reload === true, "payload excludes the event name");
    order.push("first");
    removed.dispose();
    if (addDuringDelivery) {
        addDuringDelivery = false;
        get(events.on(first, heartbeat, () => { order.push("added"); }));
        emit(heartbeat, false, true);
    }
}));
get(events.on(removed, heartbeat, () => { order.push("removed"); }));
get(events.on(first, heartbeat, () => {
    order.push("failing");
    failHandler();
}));
get(events.on(first, heartbeat, () => { order.push("last"); }));
const cancelOtherEvent = get(events.on(root, "PLAYER_REGEN_ENABLED", () => {}));
check(frameCount() === 1 && calls(heartbeat, "register") === 2, "one ordinary frame, one registration per event");

emit(heartbeat, false, true);
check(order.join(",") === "first,first,failing,last,added,failing,last", "ordered snapshot skips removals; nested delivery has its own boundary");
check(reports() === 2, "native handler and reporter errors do not stop later handlers");
first.dispose();
check(calls(heartbeat, "unregister") === 1 && calls("PLAYER_REGEN_ENABLED", "unregister") === 0, "only last listener unregisters");
cancelOtherEvent();
cancelOtherEvent();
check(calls("PLAYER_REGEN_ENABLED", "unregister") === 1, "cancel is idempotent");

const single = runtime.scope();
const singleOrder: string[] = [];
get(events.on(single, heartbeat, () => {
    singleOrder.push("only");
    get(events.on(single, heartbeat, () => { singleOrder.push("late"); }));
}));
emit(heartbeat, false, true);
check(singleOrder.join(",") === "only", "sole listener fast path defers later additions");
single.dispose();

const steady = runtime.scope();
let deliveries = 0;
const count = () => { deliveries++; };
get(events.on(steady, heartbeat, count));
const removeSecond = get(events.on(steady, heartbeat, count));
emit(heartbeat, false, false);
collectgarbage("collect");
collectgarbage("stop");
const before = collectgarbage("count");
for (let i = 0; i < 256; i++) emit(heartbeat, false, false);
const allocated = collectgarbage("count") - before;
collectgarbage("restart");
check(deliveries === 514 && allocated === 0, "Unchanged subscriptions forward events without allocating per delivery");
removeSecond();
emit(heartbeat, false, false);
check(deliveries === 515, "Cancellation invalidates a reused snapshot");
steady.dispose();

let typedSecret = false;
const cancelTyped = get(events.on(root, "UNIT_SPELLCAST_START", (_, guid: string | SecretValue<string>) => {
    typedSecret = isSecret(guid);
}));
const cancelCast = get(events.on(root, "UNIT_SPELLCAST_START", expectCastArgs));
castWithSecret();
check(typedSecret && exactCastDelivered(), "secret payload and trailing nil preserved");
cancelTyped();
cancelCast();

const unitEvent = "UNIT_HEALTH";
const units: string[] = [];
const cancelWide = get(events.on(root, unitEvent, unit => { units.push("wide:" + unit); },
    { units: ["target", "focus", "PLAYER", "player", "focus"] }));
const cancelPair = get(events.on(root, unitEvent, unit => { units.push("pair:" + unit); }, { units: ["player", "focus"] }));
const cancelTarget = get(events.on(root, unitEvent, unit => { units.push("target:" + unit); }, { unit: "TARGET" }));
const cancelPairOther = get(events.on(root, "UNIT_POWER_UPDATE", () => {}, { units: ["focus", "player"] }));
check(frameCount() === 3 && calls(unitEvent, "register", "focus", "player") === 1 && calls(unitEvent, "register", "target") === 1,
    "reuse normalized pairs and singletons across listeners and events");
emit(unitEvent, "party1");
emit(unitEvent, "focus");
emit(unitEvent, "target");
check(units.join(",") === "wide:focus,pair:focus,wide:target,target:target", "disjoint native groups forward only matching units once");
cancelWide();
check(calls(unitEvent, "unregister", "focus", "player") === 0 && calls(unitEvent, "unregister", "target") === 0, "shared existing listeners stay registered");
cancelPair();
cancelTarget();
cancelPairOther();
check(calls(unitEvent, "unregister", "focus", "player") === 1 && calls(unitEvent, "unregister", "target") === 1, "last filtered listener unregisters");

rejectNext("partial", "target");
const failed = events.on(root, unitEvent, () => error("failed registration delivered"), { units: ["focus", "player", "target"] });
check(!failed.ok && failed.reason === "Could not register native event UNIT_HEALTH", "opaque native registration failure returned without string conversion");
check(calls(unitEvent, "unregister", "focus", "player") === 2 && calls(unitEvent, "unregister", "target") === 2, "roll back earlier group and partial native registration");
emit(unitEvent, "focus");
emit(unitEvent, "target");
rejectNext("false", "target");
check(!events.on(root, unitEvent, () => {}, { unit: "target" }).ok, "native false result is a failure");
get(events.on(root, unitEvent, () => { units.push("retried"); }, { unit: "target" }));
emit(unitEvent, "target");
check(units[units.length - 1] === "retried" && frameCount() === 3, "retry reuses frames after failed registration");
root.dispose();
check(calls(unitEvent, "unregister", "target") === 3, "owner disposal releases remaining registration");

const legacyOwner = runtime.scope();
let legacyCanceled = false;
let legacyDelivered = false;
const legacyEvents = createEvents((owner, event, handler, options) => {
    check(owner === legacyOwner && options?.coalesce === "frame" && options.label === "legacy", "legacy adapter forwards host options");
    if (event === heartbeat) {
        const deliver = handler as (this: void, event: typeof heartbeat, login: boolean, reload: boolean) => void;
        deliver(heartbeat, true, false);
    }
    return () => { legacyCanceled = true; };
});
get(legacyEvents.on(legacyOwner, heartbeat, (login, reload) => {
    legacyDelivered = login === true && reload === false;
}, { coalesce: "frame", label: "legacy" }));
legacyOwner.dispose();
check(legacyDelivered && legacyCanceled, "legacy subscribe still delivers payload and cancels on scope disposal");

const trace = createWorkTrace();
const watch = runtime.scope();
const hp = ref(75);
const power = ref(15);
let shown = 0;
const health = watch.computed(() => hp.value * 2);
bindValue<number>(watch, health, amount => { shown = amount; });
bindValue(watch, power, () => {});
get(events.on(watch, "UNIT_HEALTH", () => { hp.value++; }));
get(events.on(watch, "UNIT_POWER_UPDATE", () => { power.value++; }));
observeWork(trace.observer);
emit("UNIT_HEALTH", "player");
emit("UNIT_HEALTH", "player");
emit("UNIT_POWER_UPDATE", "player", "MANA");
runtime.frameJobs.step(true);
const totals = trace.snapshot().join(",");
check(shown === 154 && totals.includes("UNIT_HEALTH|2|2|1|0|1|1|0|0")
    && totals.includes("UNIT_POWER_UPDATE|1|1|0|0|1|1|0|0"), "Deferred work stays with the right input: " + totals);
watch.dispose();
observeWork();

declare function noPayload(this: void): void;
declare function refreshCount(this: void): number;
loadstring(`
    local deliveries = 0
    function noPayload(...)
        assert(select("#", ...) == 0)
        deliveries = deliveries + 1
    end
    function refreshCount() return deliveries end
`)();

const addon = runtime.scope();
installAppUi(runtime, addon, events, {} as Parameters<typeof installAppUi>[3]);
const screen = addon.fork();
const secondScreen = addon.fork();
let other = 0;
get(withReactiveScope(screen, () => {
    useEvents(["PLAYER_MONEY", "PLAYER_ENTERING_WORLD", "PLAYER_MONEY"], noPayload);
    useEvents(["UNIT_NAME_UPDATE", "UNIT_LEVEL"], noPayload, { unit: "player" });
    useEvents([], noPayload);
}));
get(withReactiveScope(secondScreen, () => useEvents(["PLAYER_MONEY"], () => { other++; })));
emit("PLAYER_ENTERING_WORLD", true, false);
emit("PLAYER_MONEY");
emit("UNIT_LEVEL", "target");
emit("UNIT_NAME_UPDATE", "player");
check(refreshCount() === 3 && other === 1, "Groups ignore payloads, respect unit options and skip duplicates");
screen.dispose();
emit("PLAYER_MONEY");
emit("UNIT_NAME_UPDATE", "player");
check(refreshCount() === 3 && other === 2, "Unrelated owners keep their subscriptions");
const rejected = withReactiveScope(secondScreen, () => useEvents(["PLAYER_DEAD", secureEvent], noPayload));
check(!rejected.ok && calls("PLAYER_DEAD", "unregister") === 1, "Roll back earlier registrations on rejection");
emit("PLAYER_DEAD");
emit("PLAYER_MONEY");
check(refreshCount() === 3 && other === 3, "A rejected list leaves its siblings active");
addon.dispose();
emit("PLAYER_MONEY");
check(other === 3 && calls("PLAYER_MONEY", "unregister") === 1, "Disposing a parent releases the last group");

print("event dispatcher OK");
