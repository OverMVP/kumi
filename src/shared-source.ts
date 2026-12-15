import { createFrameJob, type FrameJobOptions } from "./frame-scheduler";
import { ownedMap } from "./owned-collections";
import { currentScope, withReactiveScope } from "./reactive-scope";
import { ref, runUntracked, type ComputedOptions, type ComputedRef, type ReadonlyRef, type RefOptions } from "./reactivity";
import type { RuntimeScope } from "./runtime";
import { direct, protectLocalSetup } from "./result";

interface Entry<T> {
    scope: RuntimeScope;
    users: number;
    value: T;
}

function activeScope() {
    const scope = currentScope();
    if (!scope?.isActive()) throw new Error("Shared sources require an active setup scope");
    return scope;
}

/**
 * Define once in a module, store or parent setup. Each consumer calls the returned
 * function in its own setup. The last consumer releases the key, even if the owner
 * remains mounted. Never use a secret game value as a key.
 */
export function createSharedSource<Key extends string | number | object, Value>(this: void,
    setup: (this: void, input: Key) => Value, keyOf?: (this: void, input: Key) => string | number): (this: void, input: Key) => Value {
    const owner = activeScope();
    const entries = ownedMap<string | number | object, Entry<Value> | false>();
    owner.onDispose(() => { entries.clear(); });
    return input => {
        const consumer = activeScope();
        if (!owner.isActive()) throw new Error("Shared source owner disposed");
        const key = keyOf === undefined ? input : keyOf(input);
        let entry = entries.get(key);
        if (entry === false) throw new Error("Recursive shared source setup");
        if (entry === undefined) {
            entries.set(key, false);
            const scope = owner.fork();
            if (scope.protect === direct) scope.protect = protectLocalSetup;
            const result = runUntracked(() => withReactiveScope(scope, () => setup(input)), scope.protect);
            if (!result.ok || !result.value.ok || !scope.isActive()) {
                entries.delete(key);
                owner.report(scope.dispose());
                throw new Error(!result.ok ? result.reason : !result.value.ok ? result.value.reason : "Shared source disposed during setup");
            }
            entry = { scope, users: 0, value: result.value.value };
            entries.set(key, entry);
        }
        const retained = entry;
        retained.users++;
        function release() {
            retained.users--;
            if (retained.users > 0 || !owner.isActive()) return;
            entries.delete(key);
            owner.report(retained.scope.dispose());
        }
        const cleanup = consumer.onDispose(release);
        if (!cleanup.ok) {
            release();
            throw new Error(cleanup.reason);
        }
        return retained.value;
    };
}

/** One lazy computation for each live key within the defining scope. */
export function createSharedComputed<Key extends string | number, Value>(this: void,
    read: (this: void, key: Key) => Value, options?: string | ComputedOptions<Value>): (this: void, key: Key) => ComputedRef<Value> {
    return createSharedSource(key => activeScope().computed(() => read(key), options));
}

export interface FrameSourceOptions<Key, Value> extends Pick<FrameJobOptions, "label" | "work" | "lane">, RefOptions<Value> {
    read(this: void, key: Key): Value;
    /** Subscribe in the source scope. Reset removes the previous owner's value immediately and requests a fresh read. */
    subscribe(this: void, key: Key, invalidate: (this: void) => void, reset: (this: void, value: Value) => void): void;
}

/** A single reading owned by the active setup. Use inside createSharedSource to share derived data too. */
export function useFrameSource<Key, Value>(this: void, key: Key, options: FrameSourceOptions<Key, Value>): ReadonlyRef<Value> {
    const scope = activeScope();
    const value = ref(options.read(key), options);
    const job = createFrameJob(scope, () => { value.value = options.read(key); }, options);
    if (!job.ok) throw new Error(job.reason);
    const invalidate = job.value.schedule;
    options.subscribe(key, invalidate, next => {
        if (!scope.isActive()) return;
        value.value = next;
        invalidate();
    });
    return value;
}

/** One initial read and one retained frame job per active key. Bursts coalesce by scheduler pass. */
export function createFrameSource<Key extends string | number, Value>(this: void,
    options: FrameSourceOptions<Key, Value>): (this: void, key: Key) => ReadonlyRef<Value> {
    return createSharedSource(key => useFrameSource(key, options));
}
