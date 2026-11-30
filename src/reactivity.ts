import type { Cancel, Job, Scheduler } from "./scheduler";
import { fail, ok, type Failure, type Protect, type Result } from "./result";
import { createSignalFactory } from "./signal-kernel";
import { ownedArray, ownedSet, ownedWeakMap, type OwnedArray, type OwnedSet } from "./owned-collections";

export interface ReadonlyRef<T> {
    readonly value: T;
}

export interface Ref<T> extends ReadonlyRef<T> {
    value: T;
}

declare const signalSource: unique symbol;
declare const computedSource: unique symbol;

export interface SignalRef<T> extends Ref<T> {
    readonly [signalSource]: true;
}

export interface ComputedRef<T> extends ReadonlyRef<Result<T>> {
    readonly [computedSource]: true;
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

interface Dependency {
    readonly id: number;
    readonly observers: OwnedSet<Observer>;
    readonly refresh?: (this: void) => void;
    version: number;
}
type Cleanup = (this: void) => unknown;
interface Observer {
    dependencies: OwnedArray<Dependency>;
    seen: Record<number, number | undefined>;
    versions: Record<number, number | undefined>;
    revision: number;
    invalidate(this: void, force: boolean): void;
}

let active: Observer | undefined;
let lastDependencyId = 0;
const computations = ownedArray<{ readonly name?: string }>();
const closed = fail("The reactive scope has been disposed");

function createDependency(refresh?: Dependency["refresh"]): Dependency {
    return { id: ++lastDependencyId, observers: ownedSet<Observer>(), version: 0, refresh };
}

function circularDependency(target: { readonly name?: string }): Failure {
    let path = "Circular computed dependency: ";
    let inCycle = false;
    for (const computation of computations) {
        if (computation === target) inCycle = true;
        if (inCycle) path = path + (computation.name ?? "<computed>") + " -> ";
    }
    return fail(path + (target.name ?? "<computed>"));
}

function createObserver(invalidate: Observer["invalidate"]): Observer {
    return { dependencies: ownedArray(), seen: {}, versions: {}, revision: 0, invalidate };
}

function track(dependency: Dependency) {
    const observer = active;
    if (!observer) return;
    const { seen, revision } = observer;
    const id = dependency.id;
    const visited = seen[id];
    if (visited === revision) return;
    if (visited === undefined) {
        dependency.observers.add(observer);
        observer.dependencies.push(dependency);
    }
    seen[id] = revision;
    observer.versions[id] = dependency.version;
    return observer;
}

function invalidate(dependency: Dependency, force: boolean) {
    // Invalidation marks computed values dirty and queues observers. Reads collect dependencies later.
    for (const observer of dependency.observers) observer.invalidate(force);
}

function publish(dependency: Dependency, force = false) {
    dependency.version++;
    invalidate(dependency, force);
}

function hasChanges(observer: Observer): boolean {
    for (const dependency of observer.dependencies) {
        dependency.refresh?.();
        if (observer.versions[dependency.id] !== dependency.version) return true;
    }
    return false;
}

function unlink(observer: Observer) {
    for (const dependency of observer.dependencies) dependency.observers.delete(observer);
    observer.dependencies.length = 0;
    observer.seen = {};
    observer.versions = {};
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
        const id = dependency.id;
        if (seen[id] === revision) dependencies[retained++] = dependency;
        else {
            dependency.observers.delete(observer);
            delete seen[id];
            delete observer.versions[id];
        }
    }
    dependencies.length = retained;
    return result;
}

/** @internal Keep side effects from subscribing the caller to incidental reads. */
export function runUntracked<T>(this: void, read: (this: void) => T, protect: Protect): Result<T> {
    const previous = active;
    active = undefined;
    const result = protect(read);
    active = previous;
    return result;
}

const signalFactory = createSignalFactory(track, publish, createDependency);
const newSignal = signalFactory.create;
/** @internal Used only by setup-store persistence. Ordinary signals keep their original setter. */
export const guardSetupSignal = signalFactory.guard;

export function ref<T>(value: T, options?: RefOptions<T>): SignalRef<T> {
    return newSignal(value, options?.equals) as SignalRef<T>;
}

export type ComputedEquality = (this: void, previous: unknown, next: unknown) => boolean;
const equalValue: ComputedEquality = (previous, next) => previous === next;

class Computed<T> implements ReadonlyRef<Result<T>> {
    private readonly observers = createDependency(() => { if (this.dirty && !this.evaluating && !this.stopped) this.evaluate(); });
    private readonly observer = createObserver(force => {
        if (this.stopped || this.dirty && (!force || this.forced)) return;
        this.dirty = true;
        if (force) this.forced = true;
        invalidate(this.observers, force);
    });
    private dirty = true;
    private forced = false;
    private evaluating = false;
    private stopped = false;
    private cached: Result<T> = closed;

    constructor(private readonly read: (this: void) => Result<T>, private readonly protect: Protect,
        private readonly equals: ComputedEquality, readonly name?: string) {}

    private readonly readCompared = () => {
        const next = this.read();
        const previous = this.cached;
        return previous.ok && next.ok && this.equals(previous.value, next.value) ? previous : next;
    };

    get value(): Result<T> {
        // Keep even the closing edge so either side of a failed cycle can invalidate it.
        if (this.stopped) return closed;
        const observer = track(this.observers);
        if (this.evaluating) return circularDependency(this);
        if (this.dirty) this.evaluate();
        if (observer !== undefined) observer.versions[this.observers.id] = this.observers.version;
        return this.cached;
    }

    private evaluate() {
        this.dirty = false;
        const forced = this.forced;
        this.forced = false;
        this.evaluating = true;
        computations.push(this);
        if (forced || !this.cached.ok || hasChanges(this.observer)) {
            const result = collect(this.observer, forced ? this.read : this.readCompared, this.protect);
            const next = this.stopped ? closed : result.ok ? result.value : result;
            if (forced || !next.ok || this.cached !== next) {
                this.cached = next;
                this.observers.version++;
            }
        }
        computations.pop();
        this.evaluating = false;
        if (this.stopped) unlink(this.observer);
    }

    stop() {
        if (this.stopped) return;
        this.stopped = true;
        this.cached = closed;
        unlink(this.observer);
        publish(this.observers, true);
        this.observers.observers.clear();
    }
}

export function setupRefKind(value: unknown): "signal" | "computed" | undefined {
    if (value == null || typeof value !== "object") return undefined;
    if (signalFactory.owns(value)) return "signal";
    if (value instanceof Computed) return "computed";
    return undefined;
}

const refViews = ownedWeakMap<object, true>();

/** @internal Keep ref views recognizable when their getter returns nil in Lua. */
export function registerRefView<View extends ReadonlyRef<unknown>>(view: View): View {
    refViews.set(view, true);
    return view;
}

/** @internal Recognize Kumi refs and their views without reading the current value. */
export function isReactiveRef(value: unknown): value is ReadonlyRef<unknown> {
    return value !== null && typeof value === "object" && (refViews.has(value) || setupRefKind(value) !== undefined);
}

function cleanupFailure(value: unknown): Failure | undefined {
    if (value == null || typeof value !== "object") return;
    const candidate = value as Partial<Failure>;
    if (candidate.ok !== false || typeof candidate.reason !== "string") return;
    return candidate as Failure;
}

export function createScope(scheduler: Scheduler, equals: ComputedEquality = equalValue) {
    const { protect } = scheduler;
    const cleanup = ownedSet<Cleanup>();
    let disposed = false;

    function onDispose(stop: Cleanup) {
        if (disposed) return closed;
        cleanup.add(stop);
        return ok(() => cleanup.delete(stop));
    }

    function computedResult<T>(read: (this: void) => Result<T>, name?: string): ComputedRef<T> {
        if (disposed) return ref<Result<T>>(closed) as unknown as ComputedRef<T>;
        const value = new Computed(read, protect, equals, name);
        cleanup.add(() => value.stop());
        return value as unknown as ComputedRef<T>;
    }

    function computed<T>(read: (this: void) => T, name?: string): ComputedRef<T> {
        return computedResult(() => ok(read()), name);
    }

    function watchEffect(effect: Job): Result<Cancel> {
        return observe(effect, false);
    }

    function observe(effect: Job, everyInvalidation: boolean): Result<Cancel> {
        if (disposed) return closed;
        let stopped = false;
        let observer: Observer;
        let forced = false;

        function run() {
            if (stopped) return;
            const result = collect(observer, effect, protect);
            if (stopped) unlink(observer);
            return result.ok ? result.value : result;
        }

        function stop() {
            stopped = true;
            scheduler.cancel(refresh);
            unlink(observer);
            cleanup.delete(stop);
        }

        function refresh() {
            if (stopped) return;
            const force = forced;
            forced = false;
            if (force || everyInvalidation || hasChanges(observer)) return run();
        }
        observer = createObserver(force => {
            if (force) forced = true;
            scheduler.queue(refresh);
        });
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
        return observe(() => {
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
            const result = runUntracked(() => change(value, before), protect);
            return result.ok ? result.value : result;
        }, equals === false);
    }

    return { computed, computedResult, watchEffect, watch, onDispose, dispose, protect, isActive: () => !disposed };
}
