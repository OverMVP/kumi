import { fail, ok, type Result } from "../src/result";
import { currentScope } from "../src/reactive-scope";
import { canAccessRegion } from "./frame-access";
import type { Frame } from "./frames";
import { api, isSecret, reveal } from "./native";
import { createProtectedLayoutUpdate } from "./protected-layout";
import { driverKey, hasCreatedSecureStateHandler, registerSecureStateDriver } from "./secure-state";
import { installSecure, secureUpdate, type SecureFrame, type SecureInstallation, type SecureOptions } from "./secure-transaction";

export interface SecureTargetVisibilityOptions extends SecureOptions {
    shown: boolean;
}

export interface SecureTargetVisibilityInstallation extends SecureInstallation {
    setShown(this: void, shown: boolean): Result<void>;
}

const targetState = "vis";
const targetLabel = "kumi-visibility-target";
const targetBody = `local target = self:GetFrameRef("${targetLabel}")
if not target then return end
if newstate == "hide" then target:Hide()
elseif newstate == "show" then target:Show() end`;

/** Drive only the visibility of a referenced native frame, outside combat. */
export function secureTargetVisibility(this: void, controller: SecureFrame, target: Frame,
    options: SecureTargetVisibilityOptions): Result<SecureTargetVisibilityInstallation> {
    const shown = reveal(options.shown);
    const scope = options.scope ?? currentScope();
    if (isSecret(controller) || isSecret(target) || controller === target || typeof shown !== "boolean"
        || scope === undefined || !scope.isActive()) return fail("Target visibility requires readable frames, a boolean and an active scope");

    const initial = shown ? "show" : "hide";
    return installSecure(controller, driverKey(targetState), { ...options, scope }, [target, shown],
        (transaction, dispose, update) => {
            if (!hasCreatedSecureStateHandler(controller) || !canAccessRegion(target)) {
                return fail("Target visibility requires a Kumi-created state controller and an accessible target");
            }
            const original = reveal(target.IsShown());
            if (typeof original !== "boolean") return fail("The target's original visibility is unreadable");

            let applied = initial;
            let desired = initial;
            let closing = false;
            const layout = createProtectedLayoutUpdate(() => {
                if (closing) return;
                const next = desired;
                const result = update(() => secureUpdate(change => {
                    const before = applied;
                    change.defer(() => api.RegisterStateDriver(controller, targetState, before));
                    api.UnregisterStateDriver(controller, targetState);
                    api.RegisterStateDriver(controller, targetState, next);
                    applied = next;
                    return ok(undefined);
                }));
                if (!result.ok) return result;
            }, { scope, label: "Secure target visibility" });
            if (!layout.ok) return layout;

            const reference = transaction.ref(controller, targetLabel, target);
            if (!reference.ok) return reference;
            const cleared = transaction.write(controller, "state-" + targetState);
            if (!cleared.ok) return cleared;
            const handler = transaction.setHandler(controller, "_onstate-" + targetState, targetBody);
            if (!handler.ok) return handler;
            transaction.defer(() => {
                // Run before the handler and its reference are released.
                if (reveal(target.IsShown()) !== original) {
                    api.RegisterStateDriver(controller, targetState, original ? "show" : "hide");
                }
                api.UnregisterStateDriver(controller, targetState);
            });
            const registered = registerSecureStateDriver(transaction, controller, targetState, initial);
            if (!registered.ok) return registered;

            return ok({
                setShown: value => {
                    const next = reveal(value);
                    if (closing || typeof next !== "boolean") return fail("Target visibility is unavailable or unreadable");
                    desired = next ? "show" : "hide";
                    return layout.value.request();
                },
                dispose: () => {
                    closing = true;
                    return dispose();
                },
            });
        });
}
