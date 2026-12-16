import { ownedArray, ownedSet, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord, type OwnedSet } from "../src/owned-collections";
import { guardSetupSignal, setupRefKind, type Ref } from "../src/reactivity";
import { fail, formatFailure, ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import type { StoreStorage } from "./store-storage";

type Snapshot = Record<string, unknown>;
export interface StorePersistence {
    readonly pick: OwnedReadonlyArray<string>;
    readonly perCharacter?: boolean;
    readonly storage?: StoreStorage<Snapshot>;
}

/** Saves one store's batched field writes, or puts the fields back when storage rejects them. */
interface PendingSave {
    flush(this: void): Result<void>;
    rollback(this: void): void;
}

let batchDepth = 0;
let pendingSaves: OwnedArray<PendingSave> | undefined;
let batchFailure: Failure | undefined;

function requireSuccess<T>(result: Result<T>): T {
    if (!result.ok) throw new Error(formatFailure(result));
    return result.value;
}

function settle(failure?: Result<never>) {
    const saves = pendingSaves;
    pendingSaves = undefined;
    if (saves === undefined) return failure;
    if (failure !== undefined) {
        for (const save of saves) save.rollback();
        return failure;
    }
    let result: Result<never> | undefined;
    for (const save of saves) {
        if (result !== undefined) {
            save.rollback();
            continue;
        }
        const saved = save.flush();
        if (!saved.ok) result = saved;
    }
    return result;
}

function finishBatch<T>(result: Result<T>): Result<T> {
    if (!result.ok) batchFailure ??= result;
    batchDepth--;
    if (batchDepth > 0) return result;
    const failure = batchFailure;
    batchFailure = undefined;
    return settle(failure) ?? result;
}

function runBatch<T>(run: (this: void) => Result<T>): Result<T> {
    batchDepth++;
    let result: Result<T>;
    try {
        result = run();
    } catch (problem) {
        result = fail(String(problem));
    }
    return finishBatch(result);
}

/** Run several store writes as one change with one save per store. */
export function batch<T>(this: void, run: (this: void) => T): Result<T> {
    // Event handlers call this per update, so it wraps the callback result without a closure of its own.
    batchDepth++;
    let result: Result<T>;
    try {
        result = ok(run());
    } catch (problem) {
        result = fail(String(problem));
    }
    return finishBatch(result);
}

/** @internal The compiler passes up to three immutable captures to a lifted batch body. */
export function batchInputs<T>(this: void, run: (this: void, a: unknown, b: unknown, c: unknown) => T,
    a: unknown, b?: unknown, c?: unknown): Result<T> {
    batchDepth++;
    let result: Result<T>;
    try {
        result = ok(run(a, b, c));
    } catch (problem) {
        result = fail(String(problem));
    }
    return finishBatch(result);
}

/** @internal Forward a lifted result callback without wrapping a failure as a success. */
export function batchResultInputs<T>(this: void, run: (this: void, a: unknown, b: unknown, c: unknown) => Result<T>,
    a: unknown, b?: unknown, c?: unknown): Result<T> {
    batchDepth++;
    let result: Result<T>;
    try {
        result = run(a, b, c);
    } catch (problem) {
        result = fail(String(problem));
    }
    return finishBatch(result);
}

/** Roll back pending persisted writes when this action or a nested batch returns a failure. */
export function batchResult<T>(this: void, run: (this: void) => Result<T>): Result<T> {
    return runBatch(run);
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

export function hydrateSetupStore(id: string, scope: RuntimeScope, pick: OwnedReadonlyArray<string>, storage: StoreStorage<Snapshot>,
    cells: Readonly<Record<string, Ref<unknown>>>) {
    const selected = ownedArray<{ key: string; cell: Ref<unknown> }>();
    const peek = ownedArray<(this: void) => unknown>();
    const seen = ownedSet<Ref<unknown>>();
    for (const key of pick) {
        const cell = cells[key];
        if (cell === undefined || setupRefKind(cell) !== "signal") throw new Error("Persisted field " + key + " needs a Kumi ref");
        if (seen.has(cell)) throw new Error("Persisted field " + key + " repeats a ref");
        seen.add(cell);
        selected.push({ key, cell });
    }

    if (storage.claim !== undefined) requireSuccess(scope.onDispose(requireSuccess(storage.claim(id))));
    const restored = requireSuccess(storage.read());
    let committed: Snapshot = {};
    let complete = true;
    let writing = false;
    let hydrated = false;
    let restoring = false;
    // Lua tables drop nil values, so the changed keys are tracked separately from their previous values.
    let changed: OwnedSet<string> | undefined;
    let previous: Snapshot = {};

    function snapshot(): Snapshot {
        const next: Snapshot = {};
        for (let index = 0; index < selected.length; index++) next[selected[index].key] = peek[index]();
        return next;
    }

    function write(next: Snapshot, name: string, field?: string) {
        writing = true;
        try {
            let patch: Snapshot | undefined;
            if (complete && storage.writeFields !== undefined && selected.length > 1) {
                if (field !== undefined && next[field] !== undefined) patch = { [field]: next[field] };
                else if (changed !== undefined && changed.size < selected.length) {
                    patch = {};
                    for (const key of changed) {
                        if (next[key] === undefined) {
                            patch = undefined;
                            break;
                        }
                        patch[key] = next[key];
                    }
                }
            }
            const written = patch === undefined ? storage.write(next) : storage.writeFields!(patch);
            if (!written.ok) return fail("Could not save " + name + ": " + formatFailure(written));
            complete = true;
            committed = next;
            return ok(undefined);
        } catch (problem) {
            return fail("Could not save " + name + ": " + String(problem));
        } finally {
            writing = false;
        }
    }

    const save: PendingSave = {
        flush: () => {
            if (changed === undefined) return ok(undefined);
            const saved = write(snapshot(), "store " + id);
            if (!saved.ok) {
                save.rollback();
                return saved;
            }
            changed = undefined;
            previous = {};
            return saved;
        },
        rollback: () => {
            const keys = changed;
            const values = previous;
            changed = undefined;
            previous = {};
            if (keys === undefined) return;
            restoring = true;
            try {
                for (const { key, cell } of selected) {
                    if (keys.has(key)) cell.value = values[key];
                }
            } finally {
                restoring = false;
            }
        },
    };

    for (const field of selected) {
        const { key, cell } = field;
        const name = id + "." + key;
        const guard = guardSetupSignal(cell, next => {
            if (!hydrated || restoring) return;
            if (writing) throw new Error("Reentrant write to persisted field " + name);
            if (batchDepth > 0) {
                let keys = changed;
                if (keys === undefined) {
                    keys = ownedSet<string>();
                    changed = keys;
                    const saves = pendingSaves ??= ownedArray<PendingSave>();
                    saves.push(save);
                }
                if (!keys.has(key)) {
                    keys.add(key);
                    previous[key] = committed[key];
                }
                return;
            }
            const result = write({ ...(committed as OwnedRecord<Snapshot>), [key]: next }, "field " + name, key);
            if (!result.ok) throw new Error(result.reason);
        });
        if (guard === undefined) throw new Error("Persisted field " + key + " already has a storage owner");
        requireSuccess(scope.onDispose(guard.detach));
        peek.push(guard.peek);
    }
    for (let index = 0; index < selected.length; index++) {
        const { key, cell } = selected[index];
        const value = restored?.[key];
        if (value !== undefined) cell.value = value;
        else complete = false;
        committed[key] = peek[index]();
    }
    hydrated = true;
}
