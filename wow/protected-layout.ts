import { hostFrames } from "../src/frame-scheduler";
import { currentScope } from "../src/reactive-scope";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Job } from "../src/scheduler";
import { createFrame, type Frame, type FrameEventRegistration } from "./frames";
import { api, reveal } from "./native";
import { protectNative } from "./protect";

export interface ProtectedLayoutOptions {
    scope?: RuntimeScope;
    label?: string;
    prewarm?: boolean;
}

export interface ProtectedLayoutUpdate {
    request(this: void): Result<void>;
}

type Enqueue = (this: void) => void;
type CombatEventFrame = FrameEventRegistration & {
    SetScript(this: object, script: "OnEvent", handler: Enqueue): void;
};

const waiting = new Set<Enqueue>();
const regenEvent = "PLAYER_REGEN_ENABLED";
let combatEvents: CombatEventFrame | undefined;
let listening = false;

function nativeFailure(problem: unknown, fallback: string) {
    const reason = reveal(problem);
    return fail(typeof reason === "string" ? reason : fallback);
}

function stopListening() {
    const frame = combatEvents;
    if (frame === undefined || !listening || waiting.size !== 0) return;
    const [success, problem] = protectNative(() => frame.UnregisterEvent(regenEvent));
    if (success) listening = false;
    else {
        const { reason } = nativeFailure(problem, "Could not stop listening for the end of combat");
        protectNative(() => api.geterrorhandler()(reason));
    }
}

function flushWaiting() {
    const ready = [...waiting];
    waiting.clear();
    stopListening();
    for (const enqueue of ready) enqueue();
}

function combatFrame() {
    return combatEvents ??= createFrame("Frame") as Frame & CombatEventFrame;
}

function watchCombat(): Result<void> {
    if (listening) return ok(undefined);
    const [success, problem] = protectNative(() => {
        const frame = combatFrame();
        frame.SetScript("OnEvent", flushWaiting);
        frame.RegisterEvent(regenEvent);
    });
    if (!success) return nativeFailure(problem, "Could not listen for the end of combat");
    listening = true;
    return ok(undefined);
}

/** Complete native restoration even if the scope requesting it has been disposed. */
export function finishProtectedRestore(this: void, restore: (this: void) => Result<boolean>): Result<void> {
    const result = restore();
    if (!result.ok) return result;
    if (result.value) return ok(undefined);
    const listening = watchCombat();
    if (!listening.ok) return listening;
    waiting.add(() => {
        const restored = finishProtectedRestore(restore);
        if (!restored.ok) protectNative(() => api.geterrorhandler()(restored.reason));
    });
    return ok(undefined);
}

/** Keep the manual release handle until the native owner can be restored. */
export function bindProtectedRestore(scope: RuntimeScope, restore: (this: void) => Result<boolean>) {
    const lifetime = scope.onDispose(() => finishProtectedRestore(restore));
    if (!lifetime.ok) finishProtectedRestore(restore);
    return lifetime;
}

/** Reconcile protected layout with current state on the owning runtime's frame budget. */
export function createProtectedLayoutUpdate(this: void, commit: Job,
    { scope = currentScope(), label = "Protected layout", prewarm = false }: ProtectedLayoutOptions = {}): Result<ProtectedLayoutUpdate> {
    if (scope === undefined || !scope.isActive()) return fail("Protected layout requires an active scope");
    if (prewarm && combatEvents === undefined) {
        const [success, problem] = protectNative(combatFrame);
        if (!success) return nativeFailure(problem, "Could not prepare the protected layout event frame");
    }
    const owner = scope;
    const frames = hostFrames(owner);
    const key = {};
    const options = { lane: "normal", label } as const;
    let waiter: Enqueue | undefined;
    let committing = false;

    function enqueue() {
        if (owner.isActive()) frames.queue(key, run, options);
    }

    function cancel() {
        const pending = waiter;
        waiter = undefined;
        if (pending !== undefined && waiting.delete(pending)) stopListening();
        frames.cancel(key);
    }

    function waitForCombat() {
        frames.cancel(key);
        if (waiter !== undefined && waiting.has(waiter)) return ok(undefined);
        const ready = watchCombat();
        if (!ready.ok) return ready;
        const next = () => {
            if (waiter !== next) return;
            waiter = undefined;
            enqueue();
        };
        waiter = next;
        waiting.add(next);
        return ready;
    }

    function request(): Result<void> {
        if (!owner.isActive()) return fail("The protected layout scope has been disposed");
        const lockdown = reveal(api.InCombatLockdown());
        if (typeof lockdown !== "boolean" || lockdown) return waitForCombat();

        cancel();
        if (committing) {
            enqueue();
            return ok(undefined);
        }

        committing = true;
        const [success, result] = protectNative(commit);
        committing = false;
        return success ? result ?? ok(undefined) : nativeFailure(result, "Protected layout update failed");
    }

    function run() {
        const result = request();
        if (!result.ok) return result;
    }

    const cleanup = owner.onDispose(cancel);
    return cleanup.ok ? ok({ request }) : cleanup;
}
