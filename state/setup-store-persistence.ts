import { ownedArray, ownedSet, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { guardSetupSignal, setupRefKind, type Ref } from "../src/reactivity";
import { formatFailure, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import type { StoreStorage } from "./store";

type Snapshot = Record<string, unknown>;
export interface StorePersistence {
    readonly pick: OwnedReadonlyArray<string>;
    readonly storage: StoreStorage<Snapshot>;
}

function requireSuccess<T>(result: Result<T>): T {
    if (!result.ok) throw new Error(formatFailure(result));
    return result.value;
}

export function deferStoreWatches(scope: RuntimeScope) {
    const { watch, watchEffect } = scope;
    const pending = ownedArray<(this: void) => void>();

    function defer(start: (this: void) => Result<Cancel>): Result<Cancel> {
        let cancelled = false;
        let stop: Cancel | undefined;
        pending.push(() => {
            if (cancelled) return;
            const attached = requireSuccess(start());
            if (cancelled) attached();
            else stop = attached;
        });
        return ok(() => {
            cancelled = true;
            stop?.();
            stop = undefined;
        });
    }

    scope.watch = (read, change, options) => defer(() => watch(read, change, options));
    scope.watchEffect = effect => defer(() => watchEffect(effect));
    const restore = () => {
        scope.watch = watch;
        scope.watchEffect = watchEffect;
    };
    const unregister = requireSuccess(scope.onDispose(restore));
    return () => {
        unregister();
        restore();
        for (const start of pending) start();
    };
}

export function hydrateSetupStore(id: string, scope: RuntimeScope, { pick, storage }: StorePersistence, source: Snapshot) {
    const selected = ownedArray<{ key: string; cell: Ref<unknown> }>();
    const peek = ownedArray<(this: void) => unknown>();
    const cells = ownedSet<Ref<unknown>>();
    for (const key of pick) {
        const value = source[key];
        if (setupRefKind(value) !== "signal") throw new Error("Persisted field " + key + " needs a writable Kumi ref");
        const cell = value as Ref<unknown>;
        if (cells.has(cell)) throw new Error("Persisted field " + key + " repeats a writable ref");
        cells.add(cell);
        selected.push({ key, cell });
    }

    const restored = requireSuccess(storage.read());
    let committed: Snapshot = {};
    let writing = false;
    let hydrated = false;
    for (const field of selected) {
        const { key, cell } = field;
        const name = id + "." + key;
        const guard = guardSetupSignal(cell, next => {
            if (!hydrated) return;
            if (writing) throw new Error("Reentrant write to persisted field " + name);
            const snapshot = { ...(committed as OwnedRecord<Snapshot>), [key]: next };
            writing = true;
            try {
                const written = storage.write(snapshot);
                if (!written.ok) throw new Error("Could not save field " + name + ": " + formatFailure(written));
                committed = snapshot;
            } finally {
                writing = false;
            }
        });
        if (guard === undefined) throw new Error("Persisted field " + key + " already has a storage owner");
        requireSuccess(scope.onDispose(guard.detach));
        peek.push(guard.peek);
    }
    for (let index = 0; index < selected.length; index++) {
        const { key, cell } = selected[index];
        const value = restored?.[key];
        if (value !== undefined) cell.value = value;
        committed[key] = peek[index]();
    }
    hydrated = true;
}
