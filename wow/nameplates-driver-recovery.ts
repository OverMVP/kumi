import { ownedMap, ownedSet } from "../src/owned-collections";
import type { RuntimeScope } from "../src/runtime";
import { wait } from "../src";
import type { Frame } from "./frames";
import type { NativeNameplate } from "./nameplate-host";

interface RejectedPlate {
    readonly stock: Frame;
    readonly reason: string;
    readonly attempt: number;
    readsLeft: number;
    backoff?: "fast" | "slow";
    readyToRetry?: true;
}

interface RecoveryOptions {
    readonly discoveryAttempts: number;
    readonly slowRetryAttempt: number;
    readonly fastRetrySeconds: number;
    readonly slowRetrySeconds: number;
}

export function createNameplateRecovery(this: void, scope: RuntimeScope | undefined, options: RecoveryOptions,
    isActive: (this: void) => boolean, queue: (this: void) => void,
    retryPending: (this: void, rejectedReady: boolean, discoveryReady: boolean) => void) {
    const present = ownedSet<string>();
    const rejected = ownedMap<string, RejectedPlate>();
    const discovering = ownedMap<string, number>();
    const deferredDiscovery = ownedSet<string>();
    let recoveryQueued = false;
    let slowRecoveryQueued = false;
    const recovery = scope?.createRoutine([wait(options.fastRetrySeconds), retryRejected]);
    const slowRecovery = scope?.createRoutine([wait(options.slowRetrySeconds), retrySlow]);

    function retryRejected(this: void) {
        recoveryQueued = false;
        readyRejected("fast");
        queue();
    }

    function readyRejected(this: void, delay?: "fast" | "slow"): boolean {
        let changed = false;
        for (const [, record] of rejected) {
            if (delay === undefined || record.backoff === delay) {
                record.backoff = undefined;
                record.readyToRetry = true;
                if (delay !== "fast") record.readsLeft = 2;
                changed = true;
            }
        }
        return changed;
    }

    function resumeDiscovery(this: void): boolean {
        let changed = false;
        for (const unit of deferredDiscovery) {
            if (present.has(unit)) {
                discovering.set(unit, options.discoveryAttempts);
                changed = true;
            }
        }
        deferredDiscovery.clear();
        return changed;
    }

    function retrySlow(this: void): void {
        slowRecoveryQueued = false;
        if (isActive()) retryPending(readyRejected("slow"), resumeDiscovery());
    }

    function scheduleSlowRecovery(this: void): void {
        if (isActive() && !slowRecoveryQueued) slowRecoveryQueued = slowRecovery?.start().ok === true;
    }

    function scheduleRecovery(record: RejectedPlate): void {
        record.readyToRetry = undefined;
        if (record.attempt >= options.slowRetryAttempt || record.readsLeft === 0) {
            record.backoff = "slow";
            scheduleSlowRecovery();
            return;
        }
        record.backoff = "fast";
        if (!recoveryQueued) recoveryQueued = recovery?.start().ok === true;
    }

    function deferRejectedRead(this: void, unit: string): void {
        const record = rejected.get(unit);
        if (record?.readyToRetry !== true) return;
        if (record.readsLeft > 0) record.readsLeft -= 1;
        scheduleRecovery(record);
    }

    function retryDiscovery(this: void, unit: string): boolean {
        const remaining = discovering.get(unit);
        if (remaining === undefined) return false;
        if (remaining > 1) {
            discovering.set(unit, remaining - 1);
            return true;
        }
        discovering.delete(unit);
        deferredDiscovery.add(unit);
        scheduleSlowRecovery();
        return false;
    }


    function reject(this: void, host: NativeNameplate, reason: string): void {
        const previous = rejected.get(host.unit);
        const attempt = previous?.stock === host.stock ? Math.min(previous.attempt + 1, options.slowRetryAttempt) : 1;
        const record: RejectedPlate = { stock: host.stock, reason, attempt, readsLeft: 2 };
        rejected.set(host.unit, record);
        if (attempt === 1) {
            scope?.nextTick(() => {
                if (rejected.get(host.unit) !== record) return;
                record.readyToRetry = true;
                queue();
            }, "Next tick / retry plate");
        } else scheduleRecovery(record);
    }


    function cancelRetries(this: void): void {
        recovery?.cancel();
        slowRecovery?.cancel();
        recoveryQueued = false;
        slowRecoveryQueued = false;
    }

    return { present, rejected, discovering, deferredDiscovery, readyRejected, resumeDiscovery, scheduleSlowRecovery,
        deferRejectedRead, retryDiscovery, reject, cancelRetries };
}
