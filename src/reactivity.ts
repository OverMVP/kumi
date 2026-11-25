import type { Cancel, Job, Scheduler } from "./scheduler";
import { fail, ok, type Failure, type Protect, type Result } from "./result";

export interface ReadonlyRef<T> {
    readonly value: T;
}

export interface Ref<T> extends ReadonlyRef<T> {
    value: T;
}

/** A pure comparison, or false to invalidate on every write or tracked read. */
export type Equality<T> = false | ((this: void, previous: T, next: T) => boolean);

export interface RefOptions<T> {
    equals?: Equality<T>;
}

export interface WatchOptions<T> {
    immediate?: boolean;
    equals?: Equality<T>;
}

type Dependency = Set<Observer>;
type Cleanup = (this: void) => unknown;
interface Observer {
    dependencies: Dependency[];
    seen: Map<Dependency, number>;
    revision: number;
    invalidate: Job;
}

let active: Observer | undefined;
const computations: { readonly name?: string }[] = [];
const closed = fail("The reactive scope has been disposed");

function createObserver(invalidate: Job): Observer {
    return { dependencies: [], seen: new Map(), revision: 0, invalidate };
}

function track(dependency: Dependency) {
    if (!active) return;
    const seen = active.seen.get(dependency);
    if (seen === active.revision) return;
    if (seen === undefined) {
        dependency.add(active);
        active.dependencies.push(dependency);
    }
    active.seen.set(dependency, active.revision);
}

function notify(dependency: Dependency) {
    // Invalidation marks computed values dirty and queues observers. Reads collect dependencies later.
    for (const observer of dependency) observer.invalidate();
}

function unlink(observer: Observer) {
    for (const dependency of observer.dependencies) dependency.delete(observer);
    observer.dependencies.length = 0;
    observer.seen.clear();
}

function collect<T>(observer: Observer, read: (this: void) => T, protect: Protect): Result<T> {
    const previous = active;
    active = observer;
    const revision = ++observer.revision;
    const result = protect(read);
    active = previous;
    // Keep stable subscriptions and remove only dependencies the latest run stopped reading.
    const { dependencies, seen } = observer;
    let retained = 0;
    for (const dependency of dependencies) {
        if (seen.get(dependency) === revision) dependencies[retained++] = dependency;
        else {
            dependency.delete(observer);
            seen.delete(dependency);
        }
    }
    dependencies.length = retained;
    return result;
}

class Signal<T> implements Ref<T> {
    private readonly observers: Dependency = new Set();

    // A present default avoids a Lua descriptor-chain lookup for an absent field on every write.
    constructor(private current: T, private readonly equals: Equality<T> | true = true) {}

    get value(): T {
        track(this.observers);
        return this.current;
    }

    set value(next: T) {
        const { current, equals } = this;
        if (equals === true) {
            if (next === current) return;
        } else if (equals !== false && equals(current, next)) return;
        this.current = next;
        notify(this.observers);
    }
}

export function ref<T>(value: T, options?: RefOptions<T>): Ref<T> {
    return new Signal(value, options?.equals);
}

class Computed<T> implements ReadonlyRef<Result<T>> {
    private readonly observers: Dependency = new Set();
    private readonly observer = createObserver(() => {
        if (this.dirty || this.stopped) return;
        this.dirty = true;
        notify(this.observers);
    });
    private dirty = true;
    private evaluating = false;
    private stopped = false;
    private cached: Result<T> = closed;

    constructor(private readonly read: (this: void) => Result<T>, private readonly protect: Protect, readonly name?: string) {}

    get value(): Result<T> {
        // Keep even the closing edge so either side of a failed cycle can invalidate it.
        if (this.stopped) return closed;
        track(this.observers);
        if (this.evaluating) {
            const cycle = computations.slice(computations.indexOf(this));
            cycle.push(this);
            return fail("Circular computed dependency: " + cycle.map(node => node.name ?? "<computed>").join(" -> "));
        }
        if (this.dirty) this.evaluate();
        return this.cached;
    }

    private evaluate() {
        this.dirty = false;
        this.evaluating = true;
        computations.push(this);
        const result = collect(this.observer, this.read, this.protect);
        this.cached = this.stopped ? closed : result.ok ? result.value : result;
        computations.pop();
        this.evaluating = false;
        if (this.stopped) unlink(this.observer);
    }

    stop() {
        if (this.stopped) return;
        this.stopped = true;
        this.cached = closed;
        unlink(this.observer);
        notify(this.observers);
        this.observers.clear();
    }
}

function cleanupFailure(value: unknown): Failure | undefined {
    if (typeof value !== "object" || value === null || !("ok" in value) || value.ok !== false
        || !("reason" in value) || typeof value.reason !== "string") return;
    return value as Failure;
}

export function createScope(scheduler: Scheduler) {
    const { protect } = scheduler;
    const cleanup = new Set<Cleanup>();
    let disposed = false;

    function onDispose(stop: Cleanup) {
        if (disposed) return closed;
        cleanup.add(stop);
        return ok(() => cleanup.delete(stop));
    }

    function computedResult<T>(read: (this: void) => Result<T>, name?: string): ReadonlyRef<Result<T>> {
        if (disposed) return ref<Result<T>>(closed);
        const value = new Computed(read, protect, name);
        cleanup.add(() => value.stop());
        return value;
    }

    function computed<T>(read: (this: void) => T, name?: string): ReadonlyRef<Result<T>> {
        return computedResult(() => ok(read()), name);
    }

    function watchEffect(effect: Job): Result<Cancel> {
        if (disposed) return closed;
        let stopped = false;
        const observer = createObserver(() => scheduler.queue(run));

        function run() {
            if (stopped) return;
            const result = collect(observer, effect, protect);
            if (stopped) unlink(observer);
            return result.ok ? result.value : result;
        }

        function stop() {
            stopped = true;
            scheduler.cancel(run);
            unlink(observer);
            cleanup.delete(stop);
        }

        cleanup.add(stop);
        const result = run();
        if (result) {
            stop();
            return result;
        }
        return ok(stop);
    }

    function dispose(): Result<void> {
        if (disposed) return ok(undefined);
        disposed = true;
        let failure: Failure | undefined;
        for (const stop of [...cleanup]) {
            const result = protect(stop);
            failure ??= result.ok ? cleanupFailure(result.value) : result;
        }
        cleanup.clear();
        return failure ?? ok(undefined);
    }

    function watch<T>(read: (this: void) => T, change: (this: void, value: T, previous: T | undefined) => void | Failure,
        options: boolean | WatchOptions<T> = false): Result<Cancel> {
        const immediate = typeof options === "boolean" ? options : options.immediate;
        const equals = typeof options === "boolean" ? undefined : options.equals;
        let initialized = false;
        let previous: T | undefined;
        return watchEffect(() => {
            const value = read();
            if (initialized) {
                if (equals === undefined) {
                    if (value === previous) return;
                } else if (equals !== false && equals(previous as T, value)) return;
            }
            const notifyChange = initialized || immediate;
            const before = previous;
            previous = value;
            initialized = true;
            if (!notifyChange) return;
            const observer = active;
            active = undefined;
            const result = protect(() => change(value, before));
            active = observer;
            return result.ok ? result.value : result;
        });
    }

    return { computed, computedResult, watchEffect, watch, onDispose, dispose, protect, isActive: () => !disposed };
}
