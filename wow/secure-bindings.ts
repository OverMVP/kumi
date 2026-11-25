import { ownedArray, type OwnedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { luaString } from "./lua-string";
import { api, isSecret } from "./native";
import {
    installSecure, missingInput, namedButton, readableArray, secureFrame, secureUpdate, type SecureButton, type SecureFrame, type SecureInstallation,
    type SecureOptions,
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
