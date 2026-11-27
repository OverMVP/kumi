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
}
type Cleanup = (this: void) => unknown;
interface Observer {
    dependencies: OwnedArray<Dependency>;
    seen: Record<number, number | undefined>;
    revision: number;
    invalidate: Job;
}

let active: Observer | undefined;
let lastDependencyId = 0;
const computations = ownedArray<{ readonly name?: string }>();
const closed = fail("The reactive scope has been disposed");

function createDependency() {
    return { id: ++lastDependencyId, observers: ownedSet<Observer>() };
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

function createObserver(invalidate: Job): Observer {
    return { dependencies: ownedArray(), seen: {}, revision: 0, invalidate };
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
}

function notify(dependency: Dependency) {
    // Invalidation marks computed values dirty and queues observers. Reads collect dependencies later.
    for (const observer of dependency.observers) observer.invalidate();
}

function unlink(observer: Observer) {
    for (const dependency of observer.dependencies) dependency.observers.delete(observer);
    observer.dependencies.length = 0;
    observer.seen = {};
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
        }
    }
    dependencies.length = retained;
    return result;
}

const signalFactory = createSignalFactory(track, notify, createDependency);
const newSignal = signalFactory.create;
/** @internal Used only by setup-store persistence. Ordinary signals keep their original setter. */
export const guardSetupSignal = signalFactory.guard;

export function ref<T>(value: T, options?: RefOptions<T>): SignalRef<T> {
    return newSignal(value, options?.equals) as SignalRef<T>;
}

class Computed<T> implements ReadonlyRef<Result<T>> {
    private readonly observers = createDependency();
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
        if (this.evaluating) return circularDependency(this);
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

export function createScope(scheduler: Scheduler) {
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
        const value = new Computed(read, protect, name);
        cleanup.add(() => value.stop());
        return value as unknown as ComputedRef<T>;
    }

    function computed<T>(read: (this: void) => T, name?: string): ComputedRef<T> {
        return computedResult(() => ok(read()), name);
    }

    function watchEffect(effect: Job): Result<Cancel> {
        if (disposed) return closed;
        let stopped = false;
        let observer: Observer;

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

        observer = createObserver(() => scheduler.queue(run));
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
