import type { OwnedArray, OwnedReadonlyArray, OwnedRecord, OwnedSet } from "../src/owned-collections";
import { currentScope } from "../src/reactive-scope";
import { fail, ok, type Failure, type Result } from "../src/result";
import { scopeWith, type RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import type { Button, Frame } from "./frames";
import { luaString } from "./lua-string";
import { weakKeys } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { protectNative } from "./protect";
import { createProtectedLayoutUpdate } from "./protected-layout";

export type SecureFrame = Pick<Frame, "SetAttribute" | "IsProtected" | "IsShown" | "Show" | "Hide" |
    "HasAccessConstraints" | "HasAnyForbiddenAspects" | "GetName" | "GetParent"> & {
    GetAttribute(this: object, name: string): unknown;
};
export type SecureButton = SecureFrame & Pick<Button, "RegisterForClicks">;
export type SecureScript = "OnClick" | "OnEnter" | "OnLeave" | "OnShow" | "OnHide";

export interface SecureOptions {
    scope?: RuntimeScope;
    cleanupScope?: RuntimeScope;
}

export interface SecureInstallation {
    dispose(this: void): Result<void>;
}

type Step = (this: void) => void | Result<void>;
type FrameScripts = {
    HasScript(this: object, script: SecureScript): boolean;
    GetScript(this: object, script: SecureScript | "OnAttributeChanged"): unknown;
};
type AttributeFrame = { SetAttribute(this: object, name: string, value?: unknown): void };

interface Mount {
    scope: RuntimeScope;
    budget: RuntimeScope;
    identity: readonly unknown[];
    handle?: SecureInstallation;
    closing(this: void): boolean;
    dispose(this: void): Result<void>;
}

declare function rawget<Value>(this: void, registry: object, frame: SecureFrame): Value | undefined;
declare function rawset<Value>(this: void, registry: object, frame: SecureFrame, value: Value): void;

const mounts = weakKeys({});
const claims = weakKeys({});
// A nil hole makes the length and iteration boundary of a Lua array ambiguous.
export const missingInput = {};
let generation = 0;

export function nativeResult<T>(run: (this: void) => Result<T>, fallback: string): Result<T> {
    const [success, value] = protectNative(run);
    if (success) return value;
    const message = reveal(value);
    return fail(typeof message === "string" ? message : fallback);
}

export function unlocked(): boolean {
    return reveal(api.InCombatLockdown()) === false;
}

export function secureFrame(frame: SecureFrame, explicit = false): Result<void> {
    const [protectedState, explicitState] = frame.IsProtected();
    return reveal(protectedState) === true && (!explicit || reveal(explicitState) === true)
        && reveal(frame.HasAccessConstraints()) === false && reveal(frame.HasAnyForbiddenAspects()) === false
        ? ok(undefined) : fail(explicit ? "An accessible, explicitly protected frame is required" : "An accessible protected frame is required");
}

export function attributeName(value: string): boolean {
    return !isSecret(value) && typeof value === "string" && luaString.match(value, "^[a-zA-Z][a-zA-Z0-9_-]*$") !== undefined
        && luaString.match(value, "^kumi%-secure%-") === undefined && luaString.match(value, "^frameref%-") === undefined;
}

export function readableArray(value: unknown): boolean {
    return !isSecret(value) && Array.isArray(value);
}

export function luaLiteral(value: string): string {
    return luaString.format("%q", value);
}

export function positiveInteger(value: unknown): value is number {
    return !isSecret(value) && typeof value === "number" && value > 0 && value <= 9007199254740991 && Math.floor(value) === value;
}

export function namedButton(frame: SecureButton): string | undefined {
    const name = reveal(frame.GetName());
    return typeof name === "string" && luaString.match(name, "^[a-zA-Z_][a-zA-Z0-9_]*$") !== undefined ? name : undefined;
}

export function scriptOf(frame: SecureFrame, script: SecureScript | "OnAttributeChanged"): unknown {
    return (frame as SecureFrame & FrameScripts).GetScript(script);
}

export function setAttribute(frame: SecureFrame, name: string, value?: unknown): void {
    (frame as SecureFrame & AttributeFrame).SetAttribute(name, value);
}

export function combineFailure(failure: Failure, cleanup: Result<void>): Failure {
    return cleanup.ok ? failure : fail(failure.reason + ". Cleanup failed: " + cleanup.reason);
}

export class SecureTransaction {
    private readonly steps = [] as Step[] as OwnedArray<Step>;
    private readonly reservations = [] as Cancel[] as OwnedArray<Cancel>;

    defer(this: SecureTransaction, undo: Step): void {
        this.steps.push(undo);
    }

    claim(this: SecureTransaction, frame: SecureFrame, key: string): Result<void> {
        let keys = rawget<OwnedSet<string>>(claims, frame);
        if (keys === undefined) {
            keys = new Set<string>() as OwnedSet<string>;
            rawset(claims, frame, keys);
        }
        if (keys.has(key)) return fail("Secure frame already owns " + key);
        keys.add(key);
        this.reservations.push(() => { keys.delete(key); });
        return ok(undefined);
    }

    capture(this: SecureTransaction, frame: SecureFrame, name: string): Result<void> {
        const previous = frame.GetAttribute(name);
        if (isSecret(previous)) return fail("Secure attribute is unreadable: " + name);
        this.defer(() => {
            const current = frame.GetAttribute(name);
            if (isSecret(current) || current !== previous) setAttribute(frame, name, previous);
        });
        return ok(undefined);
    }

    write(this: SecureTransaction, frame: SecureFrame, name: string, value?: unknown): Result<void> {
        const captured = this.capture(frame, name);
        if (!captured.ok) return captured;
        if (frame.GetAttribute(name) !== value) setAttribute(frame, name, value);
        return ok(undefined);
    }

    setHandler(this: SecureTransaction, frame: SecureFrame, name: string, body: string): Result<void> {
        const previous = frame.GetAttribute(name);
        if (isSecret(previous) || previous !== undefined) return fail("Secure handler already exists: " + name);
        this.defer(() => {
            const current = frame.GetAttribute(name);
            if (!isSecret(current) && current === body) setAttribute(frame, name);
        });
        setAttribute(frame, name, body);
        return ok(undefined);
    }

    ref(this: SecureTransaction, frame: SecureFrame, name: string, reference: SecureFrame): Result<void> {
        const attribute = "frameref-" + name;
        const previous = frame.GetAttribute(attribute);
        if (isSecret(previous) || previous !== undefined) return fail("Secure frame reference already exists: " + name);
        let owned: unknown;
        this.defer(() => {
            const current = frame.GetAttribute(attribute);
            if (owned !== undefined && !isSecret(current) && current === owned) setAttribute(frame, attribute);
        });
        const result = nativeResult(() => {
            api.SecureHandlerSetFrameRef(frame, name, reference);
            return ok(undefined);
        }, "Could not set the secure frame reference: " + name);
        const current = frame.GetAttribute(attribute);
        if (!isSecret(current)) owned = current;
        return !result.ok ? result : owned === undefined ? fail("Could not set the secure frame reference: " + name) : result;
    }

    wrap(this: SecureTransaction, frame: SecureFrame, script: SecureScript, header: SecureFrame, before: string, after?: string,
        ownership: string = script): Result<void> {
        if (!(frame as SecureFrame & FrameScripts).HasScript(script)) return fail("Frame does not support " + script);
        const reserved = this.claim(frame, ownership);
        if (!reserved.ok) return reserved;

        // A native wrap can be covered by another addon's wrap. Disable our own
        // body on release even when the client can only unwrap the top script.
        const marker = "kumi-secure-" + ownership;
        const token = ++generation;
        const installed = this.write(frame, marker, token);
        if (!installed.ok) return installed;
        const guard = `if self:GetAttribute("${marker}") ~= ${token} then return end\n`;
        const previous = scriptOf(frame, script);
        let wrapped: unknown;
        this.defer(() => {
            if (wrapped !== undefined && scriptOf(frame, script) === wrapped) api.SecureHandlerUnwrapScript(frame, script);
        });
        const result = nativeResult(() => {
            api.SecureHandlerWrapScript(frame, script, header, guard + before, after === undefined ? undefined : guard + after);
            return ok(undefined);
        }, "Could not wrap " + script);
        const current = scriptOf(frame, script);
        if (current !== previous && typeof current === "function") wrapped = current;
        return !result.ok ? result : wrapped === undefined ? fail("The client did not install " + script) : result;
    }

    dispose(this: SecureTransaction): Result<void> {
        let failure: Failure | undefined;
        for (let index = this.steps.length - 1; index >= 0; index--) {
            const undo = this.steps[index];
            const result = nativeResult(() => undo() ?? ok(undefined), "Could not release a secure operation");
            if (result.ok) this.steps.splice(index, 1);
            else failure ??= result;
        }
        if (failure === undefined) {
            for (const release of this.reservations) release();
            this.reservations.length = 0;
        }
        return failure ?? ok(undefined);
    }
}

export function secureUpdate(run: (this: void, transaction: SecureTransaction) => Result<void>): Result<void> {
    const transaction = new SecureTransaction();
    const result = nativeResult(() => run(transaction), "Could not update a secure installation");
    return result.ok ? result : combineFailure(result, transaction.dispose());
}

function sameInputs(first: readonly unknown[], second: readonly unknown[]): boolean {
    const previous = first as OwnedReadonlyArray<unknown>;
    const current = second as OwnedReadonlyArray<unknown>;
    return previous.length === current.length && previous.every((value, index) => value === current[index]);
}

export function installSecure<T extends SecureInstallation>(
    frame: SecureFrame, key: string, options: SecureOptions, identity: readonly unknown[],
    setup: (this: void, transaction: SecureTransaction, dispose: SecureInstallation["dispose"],
        update: (this: void, run: (this: void) => Result<void>) => Result<void>) => Result<T>,
): Result<T> {
    const scope = options.scope ?? currentScope();
    const budget = options.cleanupScope ?? scope;
    if (scope === undefined || budget === undefined || !scope.isActive() || !budget.isActive()) {
        return fail("Secure installation requires active ownership and cleanup scopes");
    }
    return nativeResult(() => {
        if (!unlocked()) return fail("Secure setup requires readable, inactive combat lockdown");
        let entries = rawget<Record<string, Mount | undefined>>(mounts, frame);
        if (entries === undefined) {
            entries = {};
            rawset(mounts, frame, entries);
        }
        const previous = entries[key];
        if (previous !== undefined) {
            if (previous.closing()) {
                const released = previous.dispose();
                if (!released.ok) return released;
                if (entries[key] === previous) return fail("Secure installation is still being released");
            } else {
                if (previous.scope === scope && previous.budget === budget && previous.handle !== undefined
                    && sameInputs(previous.identity, identity)) return ok(previous.handle as T);
                return fail("A scope already owns this secure installation");
            }
        }

        const transaction = new SecureTransaction();
        let closing = false;
        let busy = true;
        let finished = false;
        let stopWaiting: Cancel | undefined;
        let detach: Cancel | undefined;
        // Cleanup can outlive the view. It borrows the selected frame budget
        // and releases its own pending job once it has retired the native state.
        const cleanupOwner: RuntimeScope = scopeWith(budget, {
            isActive: () => !finished,
            onDispose: cancel => {
                stopWaiting = cancel;
                return ok(() => {
                    const waiting = stopWaiting !== undefined;
                    stopWaiting = undefined;
                    return waiting;
                });
            },
        });
        const retry = createProtectedLayoutUpdate(() => {
            const result = release();
            if (!result.ok) return result;
        }, { scope: cleanupOwner, label: "Secure handler cleanup", prewarm: true });
        if (!retry.ok) return retry;
        const waiting = retry.value;

        const mount: Mount = { scope, budget, identity, closing: () => closing, dispose };
        entries[key] = mount;
        const registered = scope.onDispose(() => {
            const result = dispose();
            if (!result.ok) protectNative(() => api.geterrorhandler()(result.reason));
        });
        if (registered.ok) detach = registered.value;
        const installed = registered.ok
            ? nativeResult(() => setup(transaction, dispose, update), "Could not set up a secure installation")
            : registered;
        busy = false;
        if (!installed.ok) return combineFailure(installed, dispose());
        if (closing) return combineFailure(fail("The secure installation scope was disposed during setup"), dispose());
        mount.handle = installed.value;
        return installed;

        function release(): Result<void> {
            if (finished || busy) return ok(undefined);
            busy = true;
            const released = transaction.dispose();
            busy = false;
            if (released.ok) {
                finished = true;
                if (entries?.[key] === mount) entries[key] = undefined;
                stopWaiting?.();
                detach?.();
            }
            return released;
        }

        function dispose(): Result<void> {
            closing = true;
            return finished || busy ? ok(undefined) : waiting.request();
        }

        function update(run: (this: void) => Result<void>): Result<void> {
            if (closing || !scope?.isActive() || busy) return fail("The secure installation is unavailable");
            if (!unlocked()) return fail("Secure updates require readable, inactive combat lockdown");
            busy = true;
            const result = nativeResult(run, "Could not update a secure installation");
            busy = false;
            if (closing) {
                const released = dispose();
                return result.ok ? released : combineFailure(result, released);
            }
            return result;
        }
    }, "Could not prepare a secure installation");
}
