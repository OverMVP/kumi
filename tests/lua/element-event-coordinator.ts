import type { LuaMultiReturn } from "@kumi/wow-generated";
import { fail, ok, type Result } from "../../src/result";
import { createRuntime, type RuntimeScope } from "../../src/runtime";
import { createElementEventCoordinator, type ElementEventCoordinator, type ElementOutsideEntry,
    type ElementOutsideLease } from "../../wow/element-event-coordinator";
import { createEventDispatcher, type EventDispatcherFrame } from "../../wow/event-dispatcher";
import { protect } from "../../wow/protect";
import type { SpecialWindowProxy } from "../../wow/special-window";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, code: string): (this: void) => void;
declare function makeMouseFrame(this: void): EventDispatcherFrame;
declare function click(this: void, button: unknown): void;
declare function opaqueClick(this: void): void;
declare function reportCount(this: void): number;
declare function opaqueError(this: void): never;
declare function nativeCalls(this: void): LuaMultiReturn<[registered: number, unregistered: number, frames: number]>;
declare function rejectRegistration(this: void): void;

loadstring(`
    local active, register, unregister, frames, reject, reports = false, 0, 0, 0, false, 0
    local receiver, deliver
    local opaque = setmetatable({}, { __tostring = function() error('opaque click value was stringified') end })
    function issecretvalue(value) return value == opaque end
    function IsShiftKeyDown() return true end
    function IsControlKeyDown() return false end
    function IsAltKeyDown() return opaque end
    function geterrorhandler() return function(reason) assert(reason == opaque); reports = reports + 1 end end
    function reportCount() return reports end
    function opaqueError() error(opaque) end
    function nativeCalls() return register, unregister, frames end
    function rejectRegistration() reject = true end
    function makeMouseFrame()
        frames = frames + 1
        local frame = {}
        function frame:SetScript(script, handler) assert(script == 'OnEvent'); receiver, deliver = self, handler end
        function frame:IsEventRegistered(event) assert(event == 'GLOBAL_MOUSE_DOWN'); return active end
        function frame:RegisterEvent(event)
            assert(not active and event == 'GLOBAL_MOUSE_DOWN'); register = register + 1
            if reject then reject = false; return false end
            active = true; return true
        end
        function frame:UnregisterEvent(event) assert(active and event == 'GLOBAL_MOUSE_DOWN'); active = false; unregister = unregister + 1; return true end
        return frame
    end
    function click(button) if active then deliver(receiver, 'GLOBAL_MOUSE_DOWN', button) end end
    function opaqueClick() click(opaque) end
`)();

let checks = 0;
function check(value: boolean, message: string) {
    checks++;
    if (!value) error(message);
}

function get<Value>(result: Result<Value>): Value {
    return result.ok ? result.value : error(result.reason);
}

const runtime = createRuntime(() => () => {}, undefined, protect);
const events = createEventDispatcher(makeMouseFrame);

type EscapeHandler = Parameters<SpecialWindowProxy["setCloseHandler"]>[0];
function host() {
    const scope = runtime.scope();
    let handler: EscapeHandler;
    let reject = false;
    const coordinator = get(createElementEventCoordinator(scope, events, {
        setCloseHandler: next => {
            if (reject) {
                reject = false;
                return fail("mock proxy rejected its handler");
            }
            handler = next;
            return ok(undefined);
        },
    }));
    return {
        scope,
        coordinator,
        armed: () => handler !== undefined,
        rejectNextEscape: () => { reject = true; },
        escape: () => {
            const close = handler;
            handler = undefined;
            close?.();
        },
    };
}

function attach(coordinator: ElementEventCoordinator, owner: RuntimeScope, entry: ElementOutsideEntry) {
    return get(coordinator.watch(owner, entry));
}

function makeLayer(coordinator: ElementEventCoordinator, owner: RuntimeScope, name: string, log: string[],
    hit: ElementOutsideEntry["hit"], options?: Pick<ElementOutsideEntry, "layerKind" | "dismissOn" | "onClickOutside">) {
    const lease: ElementOutsideLease = attach(coordinator, owner, {
        ...options,
        hit,
        onDismiss: reason => {
            log.push(name + ":" + reason);
            get(lease.setShown(false));
        },
    });
    return lease;
}

function show(...leases: ElementOutsideLease[]) {
    for (const lease of leases) get(lease.setShown(true));
}

{
    const shared = host();
    const { coordinator, scope } = shared;
    const delivered: string[] = [];
    let target = "middle";
    const base = makeLayer(coordinator, runtime.scope(), "base", delivered, () => target === "base");
    const middle = makeLayer(coordinator, runtime.scope(), "middle", delivered, () => target === "middle");
    const top = makeLayer(coordinator, runtime.scope(), "top", delivered,
        () => target === "unknown" ? undefined : target === "opener" || target === "portal" || target === "top");
    const signal = attach(coordinator, runtime.scope(), {
        hit: () => false,
        onClickOutside: event => { delivered.push(event.button + ":" + String(event.shift) + ":" + String(event.ctrl) + ":" + String(event.alt)); },
    });
    const quiet = attach(coordinator, runtime.scope(), {
        hit: () => error("hidden leases should never hit test"),
        onClickOutside: () => error("hidden lease received pointer event"),
    });
    const [eager] = nativeCalls();
    check(eager === 0 && !shared.armed(), "watch initially creates no native transport");
    show(base, middle, top, signal);
    const [registered, , frames] = nativeCalls();
    check(registered === 1 && frames === 1 && shared.armed(), "one native mouse registration covers separate mounted scopes");

    click("LeftButton");
    check(delivered.join(",") === "LeftButton:true:false:false,top:outside", "middle hit dismisses only the rows above it");
    show(top);
    delivered.length = 0;
    target = "base";
    click("LeftButton");
    check(delivered.join(",") === "LeftButton:true:false:false,top:outside,middle:outside", "base hit dismisses higher transients top down");
    show(middle, top);

    delivered.length = 0;
    for (const stopAt of ["opener", "portal", "unknown"]) {
        target = stopAt;
        click("LeftButton");
    }
    check(delivered.join(",") === "LeftButton:true:false:false,LeftButton:true:false:false,LeftButton:true:false:false",
        "opener, portal and unreadable hit stop dismissal but leave unrelated listeners active");
    delivered.length = 0;
    click("UnmappedButton");
    opaqueClick();
    check(delivered.length === 0, "unrecognized and protected mouse payloads never dispatch");
    target = "world";
    click("RightButton");
    check(delivered.join(",") === "RightButton:true:false:false,top:outside,middle:outside,base:outside",
        "a right click in the world dismisses every transient top down without suppressing outside listeners");
    check(!shared.armed(), "without a visible dismissible layer Escape is released");

    quiet.cancel();
    const [, waiting] = nativeCalls();
    check(waiting === 0, "an independent outside listener keeps the one registration");
    scope.dispose();
    const [, unregistered] = nativeCalls();
    check(unregistered === 1 && !signal.setShown(true).ok && !shared.armed(), "coordinator disposal detaches listeners across independent roots");
    signal.cancel();
}

{
    const shared = host();
    const { coordinator, scope } = shared;
    const log: string[] = [];
    const [prior] = nativeCalls();
    let target = "world";
    const first = makeLayer(coordinator, scope, "window-1", log, () => target === "window-1",
        { layerKind: "window", dismissOn: { outside: true } });
    const second = makeLayer(coordinator, scope, "window-2", log, () => target === "window-2", { layerKind: "window" });
    const pinned = makeLayer(coordinator, scope, "pinned", log, () => false, { layerKind: "window", dismissOn: { escape: false } });
    const popup = makeLayer(coordinator, scope, "popup-1", log, () => target === "popup-1");
    show(first);
    const [nativeWindows] = nativeCalls();
    check(nativeWindows === prior && shared.armed(), "an Escape-only window needs no mouse registration");
    show(popup);
    click("LeftButton");
    check(log.join(",") === "popup-1:outside" && shared.armed(), "outside dismissal keeps its native window open even with outside:true");

    show(second, popup);
    log.length = 0;
    target = "window-2";
    click("LeftButton");
    check(log.join(",") === "popup-1:outside", "clicking the second window closes the first window's popover and leaves both windows");
    show(popup);
    shared.escape();
    shared.escape();
    check(log.join(",") === "popup-1:outside,popup-1:escape,window-2:escape", "Escape closes the popover before the top native window");
    show(pinned);
    shared.escape();
    check(log.join(",") === "popup-1:outside,popup-1:escape,window-2:escape,window-1:escape" && !shared.armed(),
        "Escape skips the pinned native window without consuming subsequent presses");

    const ownOutside = attach(coordinator, scope, {
        layerKind: "window",
        hit: () => false,
        onClickOutside: event => { log.push("window sees " + event.button); },
    });
    show(ownOutside);
    click("MiddleButton");
    check(log[log.length - 1] === "window sees MiddleButton", "a window can still implement independent outside feedback");
    scope.dispose();
}

{
    const shared = host();
    const { coordinator, scope } = shared;
    const log: string[] = [];
    let baseInside = false;
    let firstPress = true;
    const base = makeLayer(coordinator, scope, "base", log, () => baseInside);
    const reopened = makeLayer(coordinator, scope, "reopened", log, () => false);
    const newLayer = makeLayer(coordinator, scope, "new layer", log, () => false);
    const removedOwner = runtime.scope();
    const opening = attach(coordinator, scope, {
        hit: () => false,
        onClickOutside: () => {
            log.push("observer");
            if (!firstPress) return;
            firstPress = false;
            get(reopened.setShown(false));
            show(reopened, newLayer);
            removedOwner.dispose();
            baseInside = true;
        },
    });
    const removed = attach(coordinator, removedOwner, {
        hit: () => false,
        onClickOutside: () => error("removed owner received the in-flight press"),
    });
    show(base, reopened, opening, removed);
    click("Button4");
    check(log.join(",") === "observer,base:outside", "press snapshots hit results and invalidates entries reopened or removed by callbacks");
    click("Button5");
    check(log.join(",") === "observer,base:outside,observer,new layer:outside,reopened:outside",
        "opened and reopened entries first participate on the next native press");

    log.length = 0;
    const lower = makeLayer(coordinator, scope, "parent", log, () => false);
    const pinned = makeLayer(coordinator, scope, "pinned transient", log, () => false, { dismissOn: { outside: false, escape: false } });
    const upper = makeLayer(coordinator, scope, "above pinned", log, () => false);
    show(lower, pinned, upper);
    click("LeftButton");
    check(log.join(",") === "observer,above pinned:outside" && shared.armed(),
        "a world click stops at a missed pinned transient and keeps its parent");
    shared.escape();
    check(log.join(",") === "observer,above pinned:outside,parent:escape" && !shared.armed(),
        "the pinned transient can opt out of Escape while its parent remains eligible");
    scope.dispose();
}

{
    const shared = host();
    const { coordinator, scope } = shared;
    const log: string[] = [];
    const [registeredBefore, unregisteredBefore] = nativeCalls();
    let toastHit: boolean | undefined = true;
    let reads = 0;
    let reopenToast = false;
    const toast: ElementOutsideLease = attach(coordinator, runtime.scope(), {
        ignoreOutside: true,
        hit: () => {
            reads++;
            if (reopenToast) {
                get(toast.setShown(false));
                show(toast);
            }
            return toastHit;
        },
    });
    show(toast);
    click("LeftButton");
    const [registeredAlone] = nativeCalls();
    check(registeredAlone === registeredBefore && reads === 0, "an ignore-only toast needs no native subscription");

    const popup = makeLayer(coordinator, scope, "popup", log, () => false);
    const listener = attach(coordinator, scope, {
        hit: () => false,
        onClickOutside: event => { log.push("outside:" + event.button); },
    });
    show(popup, listener);
    click("RightButton");
    check(log.length === 0 && reads === 1 && shared.armed(), "a visible toast hit protects outside callbacks and transient dismissal");
    toastHit = undefined;
    click("LeftButton");
    check(log.length === 0 && reads === 2 && shared.armed(), "an unknown toast hit skips the entire outside press");

    toastHit = true;
    get(toast.setShown(false));
    click("LeftButton");
    check(log.join(",") === "outside:LeftButton,popup:outside" && reads === 2, "a hidden toast does not participate in outside handling");
    toastHit = false;
    log.length = 0;
    show(toast, popup);
    click("RightButton");
    check(log.join(",") === "outside:RightButton,popup:outside" && reads === 3, "a readable miss keeps normal outside handling");

    toastHit = true;
    reopenToast = true;
    log.length = 0;
    show(popup);
    click("MiddleButton");
    check(log.join(",") === "outside:MiddleButton,popup:outside" && reads === 4, "a reopened toast does not veto the press captured for its previous generation");
    listener.cancel();
    const [registeredAfter, unregisteredAfter] = nativeCalls();
    check(registeredAfter === registeredBefore + 1 && unregisteredAfter === unregisteredBefore + 1,
        "toast and consumers share the listener, which is released when only the toast remains");
    scope.dispose();
}

{
    const shared = host();
    const { coordinator, scope } = shared;
    const log: string[] = [];
    const lease = makeLayer(coordinator, scope, "retry", log, () => false);
    rejectRegistration();
    check(!lease.setShown(true).ok && !shared.armed(), "native click registration rejects visibility as a typed failure");
    shared.rejectNextEscape();
    check(!lease.setShown(true).ok && !shared.armed(), "a rejected proxy arm rolls back visible membership and event registration");
    show(lease);
    const bad = attach(coordinator, scope, { hit: () => false, onClickOutside: opaqueError });
    const after = attach(coordinator, scope, { hit: () => false, onClickOutside: () => { log.push("after"); } });
    show(bad, after);
    click("LeftButton");
    check(reportCount() === 1 && log.join(",") === "after,retry:outside", "callback failures retain opaque errors without interrupting other leases");
    scope.dispose();
    check(!createElementEventCoordinator(scope, events, { setCloseHandler: () => ok(undefined) }).ok, "a disposed owner cannot create a coordinator");
}

print("element event coordinator: " + String(checks) + " checks passed");
