import { currentScope } from "../src/reactive-scope";
import { ownedSet, type OwnedArray, type OwnedSet } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import { canAccessRegion } from "./frame-access";
import type { Button, CommonScripts, EditBoxScripts, Frame, FrameMap } from "./frames";
import { rawField, weakKeys } from "./lua-table";
import { api, reveal } from "./native";
import { protectNative } from "./protect";

type Callback = (this: void, self: Frame, ...args: unknown[]) => void;
type EditBoxScript = Exclude<keyof EditBoxScripts, keyof CommonScripts>;
interface ScriptHost {
    HasScript(this: object, script: string): boolean;
    HookScript(this: object, script: string, handler: Callback): void;
}
type Install = (this: void, dispatch: Callback) => void;
type SecureHook = (this: void, frame: object, method: string, dispatch: Callback) => void;
type GlobalHook = (this: void, name: string, dispatch: Callback) => void;
type MethodKeys<Native> = {
    [Key in keyof Native]-?: NonNullable<Native[Key]> extends (this: infer Receiver, ...args: never[]) => unknown
        ? Receiver extends object ? Key : never
        : never;
}[keyof Native] & string;
type MethodArgs<Method> = Method extends (...args: infer Args) => unknown ? Args : never;

interface Listener {
    scope?: RuntimeScope;
    callback?: Callback;
    unlink?: Cancel;
}

interface Entry {
    installed: boolean;
    listeners: OwnedSet<Listener>;
    snapshot?: OwnedArray<Listener>;
    dispatch?: Callback;
}

type Slots = Partial<Record<string, Entry | false>>;

declare function rawget(this: void, registry: object, frame: object): Slots | undefined;
declare function rawset(this: void, registry: object, frame: object, slots: Slots): void;
declare function setmetatable<T extends object>(this: void, table: T, metatable: { __mode: "v" }): T;

const scripts = weakKeys({});
const methods = weakKeys({});
const namespaces = weakKeys({});
const functions: Slots = {};

function nativeFailure(problem: unknown) {
    const reason = reveal(problem);
    return fail(typeof reason === "string" ? reason : "Native hook registration failed");
}

function subscribe(entry: Entry, scope: RuntimeScope | undefined, callback: Callback): Result<Cancel> {
    const listener: Listener = { scope, callback };
    let listeners: OwnedSet<Listener> | undefined = entry.listeners;
    function cancel() {
        if (listeners === undefined) return;
        listeners.delete(listener);
        entry.snapshot = undefined;
        listeners = undefined;
        const unlink = listener.unlink;
        listener.unlink = undefined;
        listener.callback = undefined;
        listener.scope = undefined;
        unlink?.();
    }
    if (scope !== undefined) {
        const cleanup = scope.onDispose(cancel);
        if (!cleanup.ok) return cleanup;
        listener.unlink = cleanup.value;
    }
    listeners.add(listener);
    entry.snapshot = undefined;
    return ok(cancel);
}

function dispatcher(entry: Entry): Callback {
    return (self, ...args) => {
        const { listeners } = entry;
        if (!entry.installed || listeners.size === 0) return;
        const delivery = entry.snapshot ??= [...listeners] as OwnedArray<Listener>;
        for (const listener of delivery) {
            const callback = listener.callback;
            if (callback !== undefined && (listener.scope === undefined || listener.scope.isActive())) {
                const [success, problem] = protectNative(callback, self, ...args);
                if (!success) protectNative(() => api.geterrorhandler()(problem));
            }
        }
    };
}

/** Subscribe to an installed hook or install one native hook that serves every later listener. */
function attach(slots: Slots, key: string, scope: RuntimeScope | undefined, callback: Callback, prepare: (this: void) => Result<Install>): Result<Cancel> {
    const existing = slots[key];
    if (existing === false) return fail("An earlier native hook install could not be confirmed");
    if (existing !== undefined) {
        if (!existing.installed) return fail("The native hook is being installed");
        return subscribe(existing, scope, callback);
    }
    const prepared = prepare();
    if (!prepared.ok) return prepared;
    const entry: Entry = { installed: false, listeners: ownedSet<Listener>() };
    const registered = subscribe(entry, scope, callback);
    if (!registered.ok) return registered;
    slots[key] = entry;
    const dispatch = dispatcher(entry);
    entry.dispatch = dispatch;
    const [installed, problem] = protectNative(() => prepared.value(dispatch));
    if (!installed) {
        slots[key] = false;
        registered.value();
        return nativeFailure(problem);
    }
    entry.installed = true;
    if (scope !== undefined && !scope.isActive()) {
        registered.value();
        return fail("The hook scope closed during installation");
    }
    return registered;
}

function register(registry: object, frame: Frame, key: string, callback: Callback, scope: RuntimeScope | "manual" | undefined,
    prepare: (this: void) => Result<Install>): Result<Cancel> {
    if (scope === undefined || (scope !== "manual" && !scope.isActive())) return fail("Native hooks require an active scope");
    const [readable, result] = protectNative(() => {
        if (!canAccessRegion(frame)) return fail("Frame is inaccessible");
        let slots = rawget(registry, frame);
        if (slots === undefined) {
            // The native hook owns the live entry. A listener may itself close over the frame.
            slots = setmetatable<Slots>({}, { __mode: "v" });
            rawset(registry, frame, slots);
        }
        return attach(slots, key, scope === "manual" ? undefined : scope, callback, () => {
            const lockdown = reveal(api.InCombatLockdown());
            const [protectedState] = frame.IsProtected();
            const protectedFrame = reveal(protectedState);
            if (typeof lockdown !== "boolean" || typeof protectedFrame !== "boolean") {
                return fail("Frame protection or combat lockdown is unreadable");
            }
            if (lockdown && protectedFrame) return fail("Cannot install a hook on a protected frame in combat; retry out of combat");
            return prepare();
        });
    });
    return readable ? result : nativeFailure(result);
}

/** Run after a native frame script while its owner scope is active. */
export function hookScript<Native extends Button>(this: void, frame: Native, script: "OnEnable" | "OnDisable",
    callback: (this: void, self: NoInfer<Native>) => void, ownerScope?: RuntimeScope): Result<Cancel>;
export function hookScript<Native extends FrameMap["EditBox"], Script extends EditBoxScript>(this: void, frame: Native, script: Script,
    callback: (this: void, self: NoInfer<Native>, ...args: EditBoxScripts[Script]) => void, ownerScope?: RuntimeScope): Result<Cancel>;
export function hookScript<Native extends Frame, Script extends keyof CommonScripts>(this: void, frame: Native, script: Script,
    callback: (this: void, self: NoInfer<Native>, ...args: CommonScripts[Script]) => void,
    ownerScope?: RuntimeScope): Result<Cancel>;
export function hookScript(this: void, frame: Frame, script: keyof CommonScripts | EditBoxScript | "OnEnable" | "OnDisable",
    callback: Callback, ownerScope: RuntimeScope | undefined = currentScope()): Result<Cancel> {
    return subscribeScript(frame, script, callback, ownerScope);
}

function subscribeScript(frame: Frame, script: string, callback: Callback, ownerScope: RuntimeScope | "manual" | undefined) {
    return register(scripts, frame, script, callback, ownerScope, () => {
        // One dispatcher serves frame, button and edit box scripts. The client reports which scripts the frame supports.
        const native = frame as unknown as ScriptHost;
        if (typeof reveal(frame.HasScript) !== "function" || typeof reveal(frame.HookScript) !== "function"
            || reveal(native.HasScript(script)) !== true) return fail("Frame does not support the script");
        return ok<Install>(dispatch => native.HookScript(script, dispatch));
    });
}

/** @internal A shared CSS observer releases both scripts with its last subscriber. */
export function hookLayoutSize(this: void, frame: Frame, update: (this: void) => void): Result<Cancel> {
    const resize = subscribeScript(frame, "OnSizeChanged", update, "manual");
    if (!resize.ok) return resize;
    const show = subscribeScript(frame, "OnShow", update, "manual");
    if (!show.ok) { resize.value(); return show; }
    return ok(() => { resize.value(); show.value(); });
}

/** @internal Unscoped cast clocks own the returned cancellation themselves. */
export function hookVisibility(frame: Frame, scope: RuntimeScope | undefined, show: (this: void) => void, hide: (this: void) => void): Result<Cancel> {
    const shown = subscribeScript(frame, "OnShow", show, scope ?? "manual");
    if (!shown.ok) return shown;
    const hidden = subscribeScript(frame, "OnHide", hide, scope ?? "manual");
    if (!hidden.ok) {
        shown.value();
        return hidden;
    }
    return ok(() => { shown.value(); hidden.value(); });
}

/** Run after a native button's click script, with the mouse button and press phase, while its owner scope is active. */
export function hookButtonClick(this: void, button: Button,
    callback: (this: void, self: Button, button: string, down: boolean) => void, scope: RuntimeScope): Result<Cancel> {
    return register(scripts, button, "OnClick", callback as Callback, scope, () => {
        if (typeof reveal(button.HasScript) !== "function" || typeof reveal(button.HookScript) !== "function"
            || reveal(button.HasScript("OnClick")) !== true) return fail("Button does not support the click script");
        return ok<Install>(dispatch => button.HookScript("OnClick", dispatch));
    });
}

/** Reinstall the shared dispatcher after a stock frame replaces a script with SetScript. */
export function restoreReplacedScriptHook(this: void, frame: Frame, script: keyof CommonScripts | "OnEnable" | "OnDisable"): Result<void> {
    const [restored, problem] = protectNative(() => {
        const entry = rawget(scripts, frame)?.[script];
        if (entry === undefined || entry === false || !entry.installed || entry.dispatch === undefined) return;
        (frame as unknown as ScriptHost).HookScript(script, entry.dispatch);
    });
    return restored ? ok(undefined) : nativeFailure(problem);
}

/** Observe a native receiver method after it runs without changing its return values. */
export function hookSecureMethod<Native extends Frame, Method extends MethodKeys<Native>>(this: void, frame: Native, method: Method,
    callback: (this: void, self: NoInfer<Native>, ...args: MethodArgs<Native[Method]>) => void,
    ownerScope: RuntimeScope | undefined = currentScope()): Result<Cancel> {
    return register(methods, frame, method, callback as Callback, ownerScope, () => {
        const hook = reveal(rawField<SecureHook>(api, "hooksecurefunc"));
        if (typeof hook !== "function") return fail("hooksecurefunc is unavailable");
        if (typeof reveal(frame[method]) !== "function") return fail("Frame does not support the method");
        return ok<Install>(dispatch => hook(frame, method, dispatch));
    });
}

/** Observe a function on a WoW API namespace. The listener receives the original arguments without a receiver. */
export function hookSecureNamespace<N extends object, K extends keyof N & string>(this: void, namespace: N, name: K,
    callback: (this: void, ...args: MethodArgs<NonNullable<N[K]>>) => void,
    ownerScope: RuntimeScope | undefined = currentScope()): Result<Cancel> {
    if (ownerScope === undefined || !ownerScope.isActive()) return fail("Native hooks require an active scope");
    const [readable, result] = protectNative(() => {
        if (reveal(namespace) === undefined) return fail("API namespace is unavailable");
        let slots = rawget(namespaces, namespace);
        if (slots === undefined) {
            slots = setmetatable<Slots>({}, { __mode: "v" });
            rawset(namespaces, namespace, slots);
        }
        return attach(slots, name, ownerScope, callback as unknown as Callback, () => {
            const hook = reveal(rawField<SecureHook>(api, "hooksecurefunc"));
            if (typeof hook !== "function" || typeof reveal(namespace[name]) !== "function") return fail("API function is unavailable");
            return ok<Install>(dispatch => hook(namespace, name, dispatch));
        });
    });
    return readable ? result : nativeFailure(result);
}

/**
 * Observe a global function after it runs without changing its results, such as the client's action binding
 * handlers. The callback receives the function's arguments. One native hook serves every listener.
 */
export function hookSecureFunction(this: void, name: string, callback: (this: void, ...args: unknown[]) => void,
    ownerScope: RuntimeScope | undefined = currentScope()): Result<Cancel> {
    if (ownerScope === undefined || !ownerScope.isActive()) return fail("Native hooks require an active scope");
    const [readable, result] = protectNative(() => attach(functions, name, ownerScope, callback as Callback, () => {
        const hook = reveal(rawField<GlobalHook>(api, "hooksecurefunc"));
        if (typeof hook !== "function") return fail("hooksecurefunc is unavailable");
        if (typeof reveal(rawField(api, name)) !== "function") return fail("Global function is unavailable: " + name);
        return ok<Install>(dispatch => hook(name, dispatch));
    }));
    return readable ? result : nativeFailure(result);
}

export function hookScrollRange(this: void, frame: FrameMap["ScrollFrame"], callback: (this: void) => void, scope: RuntimeScope): Result<Cancel> {
    return register(scripts, frame as unknown as Frame, "OnScrollRangeChanged", callback, scope, () => {
        if (reveal(frame.HasScript("OnScrollRangeChanged")) !== true) return fail("Scroll frame has no range change script");
        return ok<Install>(dispatch => frame.HookScript("OnScrollRangeChanged", () => dispatch(frame as unknown as Frame)));
    });
}

/** Report a readable frame dimension on mount, show, and resize. */
export function watchFrameExtent(this: void, frame: Frame, scope: RuntimeScope, axis: "width" | "height",
    change: (this: void, extent: number) => void) {
    const read = () => {
        const extent = reveal(axis === "width" ? frame.GetWidth() : frame.GetHeight());
        if (extent !== undefined && Number.isFinite(extent)) change(Math.max(0, extent));
    };
    const sized = hookScript(frame, "OnSizeChanged", read, scope);
    if (!sized.ok) return sized;
    const shown = hookScript(frame, "OnShow", read, scope);
    if (!shown.ok) {
        sized.value(); return shown;
    }
    read();
    return ok(() => {
        sized.value(); shown.value();
    });
}
