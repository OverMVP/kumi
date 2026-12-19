import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import { fail, ok, type Result } from "../src/result";
import { createFrame, type Button, type Frame } from "./frames";
import { luaString } from "./lua-string";
import { api, isSecret, reveal } from "./native";
import { protect } from "./protect";
import { registerSecureStateDriver } from "./secure-state";
import {
    installSecure, missingInput, namedButton, readableArray, secureFrame, secureUpdate, setAttribute, type SecureButton, type SecureFrame, type SecureInstallation,
    type SecureOptions, unlocked,
} from "./secure-transaction";

export interface SecureOverrideClick {
    readonly key: string;
    readonly button: SecureButton;
    readonly mouseButton?: string;
    readonly priority?: boolean;
}

export interface SecureOverrideBindingInstallation extends SecureInstallation {
    update(this: void, clicks: readonly SecureOverrideClick[]): Result<void>;
}

export interface SecureWindowClick {
    readonly key: string;
    readonly window: Frame;
    readonly button: Button;
}

export interface SecureWindowShortcut extends SecureInstallation {
    update(this: void, target?: SecureWindowClick): Result<void>;
}

interface NativeClick {
    readonly key: string;
    readonly name: string;
    readonly mouseButton?: string;
    readonly priority: boolean;
}

function validCommandPart(value: string) {
    return !isSecret(value) && typeof value === "string" && luaString.match(value, "^[^%s:%c]+$") !== undefined;
}

function prepare(clicks: readonly SecureOverrideClick[]): Result<OwnedArray<NativeClick>> {
    if (!readableArray(clicks)) return fail("A readable list of secure click bindings is required");
    const prepared = ownedArray<NativeClick>();
    for (const click of clicks as OwnedReadonlyArray<SecureOverrideClick>) {
        if (isSecret(click) || typeof click !== "object" || click === null) return fail("Invalid secure click binding");
        const { key, mouseButton, priority = false, button } = click;
        if (!validCommandPart(key) || isSecret(mouseButton) || (mouseButton !== undefined && !validCommandPart(mouseButton))
            || isSecret(priority) || typeof priority !== "boolean") return fail("Invalid secure click binding");
        const valid = secureFrame(button);
        if (!valid.ok) return valid;
        const name = namedButton(button);
        if (name === undefined) return fail("A secure click binding needs a named button");
        prepared.push({ key, name, mouseButton, priority });
    }
    return ok(prepared);
}

function replace(owner: SecureFrame, clicks: OwnedReadonlyArray<NativeClick>) {
    api.ClearOverrideBindings(owner);
    for (const click of clicks) api.SetOverrideBindingClick(owner, click.priority, click.key, click.name, click.mouseButton);
}

export function secureOverrideBindings(this: void, owner: SecureFrame, clicks: readonly SecureOverrideClick[],
    options: SecureOptions = {}): Result<SecureOverrideBindingInstallation> {
    const ordered = clicks as OwnedReadonlyArray<SecureOverrideClick>;
    if (!readableArray(clicks) || ordered.some(click =>
        isSecret(click) || typeof click !== "object" || click === null
        || isSecret(click.key) || isSecret(click.button) || isSecret(click.mouseButton) || isSecret(click.priority))) {
        return fail("A readable list of secure click bindings is required");
    }
    const identity = ordered.flatMap(click => [click.key, click.button, click.mouseButton ?? missingInput, click.priority ?? false]);
    return installSecure(owner, "override bindings", options, identity, (transaction, dispose, update) => {
        const valid = secureFrame(owner);
        if (!valid.ok) return valid;
        const initial = prepare(clicks);
        if (!initial.ok) return initial;
        const reserved = transaction.claim(owner, "override bindings");
        if (!reserved.ok) return reserved;
        transaction.defer(() => api.ClearOverrideBindings(owner));
        replace(owner, initial.value);
        let current = initial.value;
        return ok({
            dispose,
            update: next => update(() => {
                const prepared = prepare(next);
                if (!prepared.ok) return prepared;
                const result = secureUpdate(changes => {
                    const previous = current;
                    changes.defer(() => replace(owner, previous));
                    replace(owner, prepared.value);
                    return ok(undefined);
                });
                if (result.ok) current = prepared.value;
                return result;
            }),
        });
    });
}

let windowShortcuts = 0;
const combatState = "kumiwindowcombat";
const windowRef = "kumi-shortcut-window";
const targetRef = "kumi-shortcut-target";
const combatHandler = `if newstate == 1 or newstate == "1" then self:ClearBindings() end`;
const checkWindowClick = `local window = control:GetFrameRef("${windowRef}")
local target = control:GetFrameRef("${targetRef}")
if not window or not target then return false end
local inside = false
while target do
    if not target:IsShown() then return false end
    if target == window then inside = true end
    target = target:GetParent()
end
if not inside then return false end
return nil, true`;

/** One native command on a private override owner. A combat state driver releases the key on entry. */
export interface SecureCommandShortcut extends SecureInstallation {
    /** Replace the temporary key or release it when omitted. Call again after combat to resume. */
    update(this: void, key?: string): Result<void>;
}

/** Prepare an out-of-combat shortcut for a native binding command, without writing the player's binding set. */
export function secureCommandShortcut(this: void, command: string, options: SecureOptions = {}): Result<SecureCommandShortcut> {
    const scope = options.scope ?? currentScope();
    if (scope === undefined || !scope.isActive()) return fail("A command shortcut needs an active scope");
    if (!validCommandPart(command)) return fail("A readable binding command is required");
    if (!unlocked()) return fail("A command shortcut must be prepared outside combat");
    const bind = api.SetOverrideBinding;
    if (bind === undefined) return fail("Temporary command bindings are unavailable");
    const mounted = protect(() => {
        const owner = createFrame("Frame", undefined, api.UIParent, "SecureHandlerStateTemplate") as unknown as SecureFrame;
        return installSecure(owner, "command shortcut", { scope, cleanupScope: options.cleanupScope }, [command], (transaction, dispose, update) => {
            const state = "kumicommandcombat";
            const driver = transaction.setHandler(owner, "_onstate-" + state, combatHandler);
            if (!driver.ok) return driver;
            const combat = registerSecureStateDriver(transaction, owner, state, "[combat] 1; 0");
            if (!combat.ok) return combat;
            const clear = () => api.ClearOverrideBindings(owner);
            transaction.defer(clear);
            const setKey = (key?: string) => {
                return update(() => {
                    if (isSecret(key) || (key !== undefined && !validCommandPart(key))) return fail("Invalid shortcut key");
                    clear();
                    if (key === undefined) return ok(undefined);
                    // Never restore a previous session's key on a partial failure or after combat.
                    return secureUpdate(changes => {
                        changes.defer(clear);
                        const accepted: unknown = bind(owner, false, key, command);
                        if (isSecret(accepted) || accepted === false) return fail("The client declined the shortcut");
                        return ok(undefined);
                    });
                });
            };
            return ok({ dispose, update: setKey });
        });
    });
    return mounted.ok ? mounted.value : mounted;
}

/** Forward a hardware key to a visible native window button. The secure combat driver clears its override immediately. */
export function secureWindowShortcut(this: void, options: SecureOptions = {}): Result<SecureWindowShortcut> {
    const scope = options.scope ?? currentScope();
    if (scope === undefined || !scope.isActive()) return fail("A secure window shortcut needs an active scope");
    if (!unlocked()) return fail("A secure window shortcut must be prepared outside combat");
    const mounted = protect(() => {
        const owner = createFrame("Frame", undefined, api.UIParent, "SecureHandlerStateTemplate") as unknown as SecureFrame;
        const name = "KumiWindowShortcut" + String(++windowShortcuts);
        const proxy = createFrame("Button", name, api.UIParent, "SecureActionButtonTemplate") as unknown as SecureButton;
        return installSecure(owner, "window shortcut", { scope, cleanupScope: options.cleanupScope }, [], (transaction, dispose, update) => {
            const driver = transaction.setHandler(owner, "_onstate-" + combatState, combatHandler);
            if (!driver.ok) return driver;
            const combat = registerSecureStateDriver(transaction, owner, combatState, "[combat] 1; 0");
            if (!combat.ok) return combat;
            const wrapped = transaction.wrap(proxy, "OnClick", owner, checkWindowClick);
            if (!wrapped.ok) return wrapped;
            const timing = transaction.write(proxy, "useOnKeyDown", false);
            if (!timing.ok) return timing;
            proxy.RegisterForClicks("AnyUp");
            transaction.defer(() => {
                api.ClearOverrideBindings(owner);
                setAttribute(proxy, "type");
                setAttribute(proxy, "clickbutton");
                setAttribute(owner, "frameref-" + windowRef);
                setAttribute(owner, "frameref-" + targetRef);
            });
            let current: SecureWindowClick | undefined;
            function apply(target?: SecureWindowClick) {
                api.ClearOverrideBindings(owner);
                setAttribute(proxy, "type", target === undefined ? undefined : "click");
                setAttribute(proxy, "clickbutton", target?.button);
                if (target === undefined) {
                    setAttribute(owner, "frameref-" + windowRef);
                    setAttribute(owner, "frameref-" + targetRef);
                    return;
                }
                api.SecureHandlerSetFrameRef(owner, windowRef, target.window as unknown as SecureFrame);
                api.SecureHandlerSetFrameRef(owner, targetRef, target.button as unknown as SecureFrame);
                api.SetOverrideBindingClick(owner, true, target.key, name, "LeftButton");
            }
            function setTarget(this: void, target?: SecureWindowClick) {
                return update(() => {
                    if (target !== undefined && (isSecret(target) || !validCommandPart(target.key) || isSecret(target.window) || isSecret(target.button)
                        || reveal(target.window.IsShown()) !== true || reveal(target.button.IsShown()) !== true
                        || reveal(target.window.HasAnyForbiddenAspects()) !== false || reveal(target.button.HasAnyForbiddenAspects()) !== false
                        || reveal(target.window.HasAccessConstraints()) !== false || reveal(target.button.HasAccessConstraints()) !== false)) {
                        return fail("A secure shortcut needs a readable key and an accessible, visible window button");
                    }
                    const changed = secureUpdate(next => {
                        const previous = current;
                        next.defer(() => apply(previous));
                        apply(target);
                        return ok(undefined);
                    });
                    if (changed.ok) current = target;
                    return changed;
                });
            }
            return ok({ dispose, update: setTarget });
        });
    });
    return mounted.ok ? mounted.value : mounted;
}
